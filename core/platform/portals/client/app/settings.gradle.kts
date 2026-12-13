rootProject.name = "dashapp-client"

pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
    }
}

// The shared SDUI packages live in core/platform/sdui/kotlin so any other Kotlin app can include them the same way.
include(":sdui-core", ":sdui-compose", ":composeApp")
project(":sdui-core").projectDir = file("../../../sdui/kotlin/sdui-core")
project(":sdui-compose").projectDir = file("../../../sdui/kotlin/sdui-compose")
