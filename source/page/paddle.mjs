// G6 "play": physics, keyframed animation and the mouse, mixed in one X3D event graph that X_ITE runs as it is.
//
//   TimeSensor ─► PositionInterpolator (the keyframed sweep) ─┐
//   PlaneSensor on the paddle (your drag, springs back) ──────┼─► Script PD ─► RigidBody.forces / torques
//   RigidBody.position / velocities / orientation ────────────┘        └─► the ghost (the controller's target)
//
// The paddle is a dynamic RigidBody, so the animation reaches it only as force: it shoves stones and they shove it back.
// The Script is a critically damped PD controller (ω = 2π·2 Hz, ζ = 1) with its own upright-keeping torque; the layers
// are additive: target = sweep(t) + drag. Nothing here is graded except witness 22, which reads the tracking error.

const F = (v) => v.map((x) => +(+x).toFixed(4)).join(' ');

/** The live G6 document (Referee.live(true, b)) with the paddle, its controller, sweep, sensor and ghost added.
 *  `gains`: { hz, zeta } (the failing control passes hz 0: no stiffness, so the paddle cannot follow). */
export function paddleDoc(live, b, { hz = 2, zeta = 1, sweep = 3 } = {}) {
  const ends = b.rocks.map((n) => b.end_pos[n]).filter(Boolean), med = (k) => ends.map((p) => p[k]).sort((p, q) => p - q)[ends.length >> 1] || 0;
  const cx = med(0), cz = med(2), y = 0.16, half = [0.45, 0.08, 0.12], mass = 30;
  const path = [[cx, y, cz - 1.3], [cx, y, cz + 1.3], [cx, y, cz - 1.3]];
  const body = `
      <RigidBody DEF="PADDLE_RB" containerField="bodies" mass="${mass}" position="${F(path[0])}" useGlobalGravity="false" autoDamp="false" linearDampingFactor="0" angularDampingFactor="0">
        <CollidableShape DEF="CS_PADDLE" containerField="geometry"><Shape containerField="shape"><Box size="${F(half.map((h) => 2 * h))}"/></Shape></CollidableShape>
      </RigidBody>`;
  let x = live.replace(/(<RigidBodyCollection DEF="[^"]*"[^>]*>)/, `$1${body}`);
  x = x.replace(/(<CollisionCollection containerField="collider"[^>]*>)/, '$1<CollidableShape USE="CS_PADDLE" containerField="collidables"/>');
  const scene = `
    <!-- G6 play: physics + keyframed sweep + mouse, through a PD controller (page/paddle.mjs) -->
    <!-- the sensor sits in a static Group beside the paddle: it drags in world XZ, not in the moving paddle's own frame -->
    <Group DEF="PADDLE_GRAB">
      <PlaneSensor DEF="PADDLE_DRAG" axisRotation="1 0 0 -1.570796" autoOffset="false" description="drag the paddle"/>
      <Transform DEF="PADDLE_T" translation="${F(path[0])}">
        <Shape><Box size="${F(half.map((h) => 2 * h))}"/><Appearance><Material diffuseColor="0.85 0.32 0.12" emissiveColor="0.25 0.08 0.02"/></Appearance></Shape>
      </Transform>
    </Group>
    <Transform DEF="GHOST_T" translation="${F(path[0])}">
      <Shape><IndexedLineSet coordIndex="0 1 2 3 0 -1 4 5 6 7 4 -1 0 4 -1 1 5 -1 2 6 -1 3 7 -1"><Coordinate point="${[[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]].map((c) => F(c.map((s, i) => s * half[i]))).join(', ')}"/></IndexedLineSet>
        <Appearance><Material emissiveColor="0.45 0.85 1"/></Appearance></Shape>
    </Transform>
    <TimeSensor DEF="PADDLE_CLOCK" cycleInterval="${sweep}" loop="true"/>
    <PositionInterpolator DEF="PADDLE_SWEEP" key="0 0.5 1" keyValue="${path.map(F).join(', ')}"/>
    <Script DEF="PADDLE_PD" directOutput="false">
      <field accessType="inputOnly" name="set_anim" type="SFVec3f"/>
      <field accessType="inputOnly" name="set_drag" type="SFVec3f"/>
      <field accessType="inputOnly" name="set_pos" type="SFVec3f"/>
      <field accessType="inputOnly" name="set_vel" type="SFVec3f"/>
      <field accessType="inputOnly" name="set_rot" type="SFRotation"/>
      <field accessType="inputOnly" name="set_avel" type="SFVec3f"/>
      <field accessType="initializeOnly" name="mass" type="SFFloat" value="${mass}"/>
      <field accessType="initializeOnly" name="hz" type="SFFloat" value="${hz}"/>
      <field accessType="initializeOnly" name="zeta" type="SFFloat" value="${zeta}"/>
      <field accessType="outputOnly" name="forces" type="MFVec3f"/>
      <field accessType="outputOnly" name="torques" type="MFVec3f"/>
      <field accessType="outputOnly" name="target" type="SFVec3f"/>
      <field accessType="outputOnly" name="err" type="SFFloat"/>
      <![CDATA[ecmascript:
var anim = new SFVec3f(${F(path[0]).replace(/ /g, ', ')}), drag = new SFVec3f(0, 0, 0), vel = new SFVec3f(0, 0, 0), rot = new SFRotation(0, 1, 0, 0), avel = new SFVec3f(0, 0, 0);
var vt = new SFVec3f(0, 0, 0), tPrev = -1, aPrev = null;
function set_anim(v, t) {   // the sweep's own velocity, fed forward: a PD alone lags a ramp by 2ζv/ω (0.275 m measured here)
  if (aPrev && t > tPrev) { var d = v.subtract(aPrev).multiply(1 / (t - tPrev)); if (d.length() < 20) vt = d; }
  aPrev = new SFVec3f(v.x, v.y, v.z); tPrev = t; anim = aPrev;   // copy: the browser may hand in the same object every event
}
function set_drag(v) { drag = new SFVec3f(v.x, 0, v.z); }   // the drag moves the paddle over the floor, never into it
function set_vel(v) { vel = v; }
function set_rot(r) { rot = r; }
function set_avel(v) { avel = v; }
function set_pos(p) {
  var w = 2 * Math.PI * hz, kp = mass * w * w, kd = mass * 2 * zeta * w;
  var t = anim.add(drag); t.y = anim.y;                      // the layers add: keyframed sweep + your drag
  var e = t.subtract(p);
  forces = new MFVec3f(e.multiply(kp).add(vt.subtract(vel).multiply(kd)));
  // keep it upright: torque against the tilt (axis·angle) and the spin, 1.5 Hz, critically damped, scaled by the box's
  // SMALLEST principal inertia. The first draft used one inertia (1.8) for all axes; about the long axis the box has
  // m(b²+c²)/12 = ${(mass * ((2 * half[1]) ** 2 + (2 * half[2]) ** 2) / 12).toFixed(3)}, so the effective ω·Δt reached ~1.2 at 60 Hz and the explicit step blew up (62 km).
  var a = rot.angle > Math.PI ? rot.angle - 2 * Math.PI : rot.angle, ax = rot.getAxis(), wr = 2 * Math.PI * 1.5, I = ${(mass * ((2 * half[1]) ** 2 + (2 * half[2]) ** 2) / 12).toFixed(4)};
  torques = new MFVec3f(ax.multiply(-I * wr * wr * a).subtract(avel.multiply(I * 2 * wr)));
  target = t; err = e.length();
}
]]>
    </Script>
    <ROUTE fromNode="PADDLE_CLOCK" fromField="fraction_changed" toNode="PADDLE_SWEEP" toField="set_fraction"/>
    <ROUTE fromNode="PADDLE_SWEEP" fromField="value_changed" toNode="PADDLE_PD" toField="set_anim"/>
    <ROUTE fromNode="PADDLE_DRAG" fromField="translation_changed" toNode="PADDLE_PD" toField="set_drag"/>
    <ROUTE fromNode="PADDLE_RB" fromField="position_changed" toNode="PADDLE_PD" toField="set_pos"/>
    <ROUTE fromNode="PADDLE_RB" fromField="linearVelocity_changed" toNode="PADDLE_PD" toField="set_vel"/>
    <ROUTE fromNode="PADDLE_RB" fromField="orientation_changed" toNode="PADDLE_PD" toField="set_rot"/>
    <ROUTE fromNode="PADDLE_RB" fromField="angularVelocity_changed" toNode="PADDLE_PD" toField="set_avel"/>
    <ROUTE fromNode="PADDLE_PD" fromField="forces" toNode="PADDLE_RB" toField="set_forces"/>
    <ROUTE fromNode="PADDLE_PD" fromField="torques" toNode="PADDLE_RB" toField="set_torques"/>
    <ROUTE fromNode="PADDLE_PD" fromField="target" toNode="GHOST_T" toField="set_translation"/>
    <ROUTE fromNode="PADDLE_RB" fromField="position_changed" toNode="PADDLE_T" toField="set_translation"/>
    <ROUTE fromNode="PADDLE_RB" fromField="orientation_changed" toNode="PADDLE_T" toField="set_rotation"/>
`;
  return x.replace(/(\s*<\/Scene>)/, scene + '$1');
}
