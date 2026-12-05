// Blenderizer <-> X3D-Edit bridge (prototype; written, not yet built here: no JDK/Gradle run in this session).
// X3DJSAIL is not on Maven Central: put X3DJSAIL.4.0.full.jar from https://www.web3d.org/specifications/java/X3DJSAIL.html
// into libs/ yourself (X3D-Edit ships the same library).
plugins {
    kotlin("jvm") version "2.0.21"
    application
}
repositories { mavenCentral() }
dependencies {
    implementation(files("libs/X3DJSAIL.4.0.full.jar"))
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")
}
kotlin { jvmToolchain(17) }
application { mainClass.set("blenderizer.BridgeKt") }
