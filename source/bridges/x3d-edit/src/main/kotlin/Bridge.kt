// Blenderizer <-> X3D-Edit (prototype; written, not yet compiled).
//
//   pull   : the hub's current scene (http://127.0.0.1:8930/api/bridge/manifest) into an X3D-Edit workspace folder,
//            as <scene>.x3d plus the USD layers beside it for reference
//   check  : X3DJSAIL (the library inside X3D-Edit) loads it and runs its validator; prints the RigidBodyPhysics it finds
//            and writes the scene as X3DJSAIL Java source, the form X3D-Edit users script scenes in
//   watch  : waits for X3D-Edit to save the file and reports what the author changed, DEF by DEF and field by field.
//            Returning those edits to the hub (and on to Blender) is the next step; nothing is sent yet.
//
//   gradle run --args="pull ~/X3D-Edit-workspace/blenderizer"     then open the .x3d in X3D-Edit
//   gradle run --args="check ~/X3D-Edit-workspace/blenderizer/G6.x3d"
//   gradle run --args="watch ~/X3D-Edit-workspace/blenderizer/G6.x3d"
package blenderizer

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.w3c.dom.Element
import org.web3d.x3d.jsail.Core.X3D
import org.web3d.x3d.jsail.X3DLoaderDOM
import java.io.File
import java.net.URI
import java.nio.file.FileSystems
import java.nio.file.StandardWatchEventKinds.ENTRY_MODIFY
import javax.xml.parsers.DocumentBuilderFactory

const val HUB = "http://127.0.0.1:8930"

fun get(path: String): ByteArray = URI(HUB + path).toURL().openStream().use { it.readBytes() }   // local hub only

fun pull(dir: File): File {
    val m = Json.parseToJsonElement(String(get("/api/bridge/manifest"))).jsonObject
    require(m["ok"]!!.jsonPrimitive.boolean) { "hub: " + m["error"] }
    val scene = m["scene"]!!.jsonPrimitive.content.replace(Regex("[^A-Za-z0-9_-]"), "_")
    dir.mkdirs()
    var x3d: File? = null
    for (f in m["files"]!!.jsonArray.map { it.jsonObject }) {
        val role = f["role"]!!.jsonPrimitive.content
        val name = if (role == "x3d") "$scene.x3d" else File(f["name"]!!.jsonPrimitive.content).name   // file names only
        val out = File(dir, name).apply { writeBytes(get(f["url"]!!.jsonPrimitive.content)) }
        if (role == "x3d") x3d = out
        println("  $role -> ${out.path}")
    }
    File(dir, "$scene.hub.x3d").writeBytes(x3d!!.readBytes())   // the hub's version, kept to diff the author's edits against
    println("open ${x3d!!.path} in X3D-Edit (File > Open); then run: watch ${x3d!!.path}")
    return x3d!!
}

fun check(file: File) {
    val loader = X3DLoaderDOM()
    require(loader.loadModelFromFileX3D(file.path)) { "X3DJSAIL could not load ${file.path}" }
    val x3d = loader.x3dModel as X3D
    val problems = x3d.validate()
    println(if (problems.isBlank()) "X3DJSAIL validate: no problems" else "X3DJSAIL validate:\n$problems")
    val doc = dom(file)
    val bodies = doc.getElementsByTagName("RigidBody")
    if (bodies.length > 0) {
        val coll = doc.getElementsByTagName("RigidBodyCollection").item(0) as Element
        println("RigidBodyPhysics: gravity ${coll.getAttribute("gravity")}, iterations ${coll.getAttribute("iterations")}, enabled ${coll.getAttribute("enabled").ifEmpty { "true" }}")
        for (i in 0 until bodies.length) (bodies.item(i) as Element).let { println("  ${it.getAttribute("DEF")}: mass ${it.getAttribute("mass").ifEmpty { "1" }}${if (it.getAttribute("fixed") == "true") ", fixed" else ""}") }
    }
    val java = File(file.parentFile, file.nameWithoutExtension.replace(Regex("[^A-Za-z0-9]"), "_") + ".java")
    x3d.toFileJava(java.path)   // X3DJSAIL writes the scene as a Java program that rebuilds it
    println("X3DJSAIL Java source: ${java.path}")
}

/** DEF -> (field -> value) for every DEF'd node: enough to say what an author changed in X3D-Edit. */
fun fields(file: File): Map<String, Map<String, String>> {
    val out = linkedMapOf<String, Map<String, String>>()
    val all = dom(file).getElementsByTagName("*")
    for (i in 0 until all.length) {
        val e = all.item(i) as Element
        val def = e.getAttribute("DEF")
        if (def.isEmpty()) continue
        val a = e.attributes
        out["${e.tagName} $def"] = (0 until a.length).map { a.item(it) }.filter { it.nodeName != "DEF" }.associate { it.nodeName to it.nodeValue }
    }
    return out
}

fun diff(before: Map<String, Map<String, String>>, after: Map<String, Map<String, String>>): List<String> {
    val lines = mutableListOf<String>()
    for (k in before.keys - after.keys) lines += "removed $k"
    for (k in after.keys - before.keys) lines += "added $k"
    for (k in before.keys intersect after.keys) {
        val b = before[k]!!, a = after[k]!!
        for (f in b.keys + a.keys) if (b[f] != a[f]) lines += "$k.$f: ${b[f]?.take(60)} -> ${a[f]?.take(60)}"
    }
    return lines
}

fun watch(file: File) {
    val hub = File(file.parentFile, file.nameWithoutExtension + ".hub.x3d")
    val base = fields(if (hub.exists()) hub else file)
    val ws = FileSystems.getDefault().newWatchService()
    file.parentFile.toPath().register(ws, ENTRY_MODIFY)
    println("watching ${file.path}: save in X3D-Edit to see the changes (Ctrl-C to stop)")
    while (true) {
        val key = ws.take()
        if (key.pollEvents().any { it.context().toString() == file.name }) {
            Thread.sleep(200)   // let X3D-Edit finish writing
            val d = runCatching { diff(base, fields(file)) }.getOrElse { listOf("not readable yet: ${it.message}") }
            println("--- ${java.time.LocalTime.now().withNano(0)}: ${d.size} changes against the hub's version")
            d.take(40).forEach { println("  $it") }
            // next step: POST these edits to the hub (op "x3d-edit-return"), which would hand them to Blender
        }
        key.reset()
    }
}

// X3D files carry a DOCTYPE, so it cannot be refused outright; nothing it names is ever fetched or expanded
fun dom(file: File) = DocumentBuilderFactory.newInstance().apply {
    isNamespaceAware = false
    setFeature(javax.xml.XMLConstants.FEATURE_SECURE_PROCESSING, true)
    setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false)   // never fetch the X3D DTD
    setFeature("http://xml.org/sax/features/external-general-entities", false)
    setFeature("http://xml.org/sax/features/external-parameter-entities", false)
    isXIncludeAware = false
    isExpandEntityReferences = false
}.newDocumentBuilder().apply { setEntityResolver { _, _ -> org.xml.sax.InputSource(java.io.StringReader("")) } }.parse(file)

fun main(args: Array<String>) {
    when (args.getOrNull(0)) {
        "pull" -> pull(File(args.getOrElse(1) { System.getProperty("user.home") + "/X3D-Edit-workspace/blenderizer" }.replaceFirst("~", System.getProperty("user.home"))))
        "check" -> check(File(args[1].replaceFirst("~", System.getProperty("user.home"))))
        "watch" -> watch(File(args[1].replaceFirst("~", System.getProperty("user.home"))))
        else -> println("usage: pull [dir] | check <file.x3d> | watch <file.x3d>")
    }
}
