// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import org.gradle.api.artifacts.component.ModuleComponentIdentifier
import org.gradle.api.artifacts.result.ResolvedArtifactResult
import org.gradle.maven.MavenModule
import org.gradle.maven.MavenPomArtifact
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.w3c.dom.Element
import javax.xml.parsers.DocumentBuilderFactory

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// ---------------------------------------------------------------------------
// Release signing
//
// A release APK is only distributable if it carries your key. There is deliberately
// no fallback to the debug keystore: an APK signed with the public debug key cannot be
// updated by a properly signed build, and Play rejects it. Values are read from the
// environment so no keystore path or password ever lives in a tracked file.
// ---------------------------------------------------------------------------
fun envSecret(name: String): String? = System.getenv(name)?.trim()?.takeIf { it.isNotEmpty() }

val releaseKeystorePath = envSecret("VAANI_KEYSTORE_PATH")
val releaseKeystorePassword = envSecret("VAANI_KEYSTORE_PASSWORD")
val releaseKeyAlias = envSecret("VAANI_KEY_ALIAS")
val releaseKeyPassword = envSecret("VAANI_KEY_PASSWORD")

val releaseSigningInputs = listOf(
    "VAANI_KEYSTORE_PATH" to releaseKeystorePath,
    "VAANI_KEYSTORE_PASSWORD" to releaseKeystorePassword,
    "VAANI_KEY_ALIAS" to releaseKeyAlias,
    "VAANI_KEY_PASSWORD" to releaseKeyPassword,
)

val releaseSigningProblem: String? = run {
    val missing = releaseSigningInputs.filter { it.second == null }.map { it.first }
    when {
        missing.size == releaseSigningInputs.size -> "no release keystore is configured"
        missing.isNotEmpty() -> "release signing is partially configured; missing ${missing.joinToString(", ")}"
        !file(releaseKeystorePath!!).isFile -> "keystore not found at $releaseKeystorePath"
        else -> null
    }
}

val apiBase = (project.findProperty("vaaniApiBase") as String?)
    ?: "http://10.0.2.2:3001/api/v1"

android {
    namespace = "com.vaani.crm"
    compileSdk = 36
    // Pinned so CI installs exactly what the build uses. AGP 8.11 has no
    // build-tools;36.0.0 to fall back to, and the SDK channel does not publish it.
    buildToolsVersion = "35.0.0"

    signingConfigs {
        if (releaseSigningProblem == null) {
            create("release") {
                storeFile = file(releaseKeystorePath!!)
                storePassword = releaseKeystorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }

    defaultConfig {
        applicationId = "com.vaani.crm"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.3.0"

        buildConfigField("String", "API_BASE_URL", "\"$apiBase\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
        freeCompilerArgs.add("-opt-in=androidx.compose.material3.ExperimentalMaterial3Api")
        freeCompilerArgs.add("-opt-in=androidx.compose.foundation.layout.ExperimentalLayoutApi")
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.06.01")
    implementation(composeBom)
    androidTestImplementation(composeBom)

    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.9.1")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.1")
    implementation("androidx.navigation:navigation-compose:2.9.0")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.work:work-runtime-ktx:2.10.2")
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.8.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")

    implementation(platform("com.google.firebase:firebase-bom:33.16.0"))
    implementation("com.google.firebase:firebase-messaging")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
}

// ---------------------------------------------------------------------------
// Licence gate
//
// Fails the build when a shipped runtime dependency declares a licence outside
// the approved set. Test-only dependencies may use EPL (JUnit) because they are
// never packaged into the APK. Google Play services declares its own SDK licence,
// which permits redistribution in an app but is not an open-source licence; it is
// listed as an explicit, reviewable exception rather than silently ignored.
// ---------------------------------------------------------------------------
val approvedLicenses = setOf(
    "Apache-2.0",
    "MIT",
    "ISC",
    "BSD-2-Clause",
    "BSD-3-Clause",
    "0BSD",
    "OFL-1.1",
)
val testOnlyLicenses = setOf("EPL-1.0", "EPL-2.0")
val licensedExceptions = mapOf(
    "Android-SDK" to
        "Google Play services / Firebase ship under the Android Software Development Kit " +
        "License, which allows distribution inside an app. Required only for optional FCM push.",
)

// Artifacts whose published POM omits licence metadata. Each entry is a reviewed exception:
// listenablefuture 1.0 is an empty placeholder republished by Google under Apache-2.0 and only
// arrives transitively through androidx.concurrent; hamcrest-core 1.3 is test-only and BSD-3-Clause.
val coordinateExceptions = mapOf(
    "com.google.guava:listenablefuture:1.0" to
        "Apache-2.0 (POM omits license; placeholder artifact from Google)",
    "org.hamcrest:hamcrest-core:1.3" to
        "BSD-3-Clause (POM omits license; test-only through JUnit)",
)

fun normalizeLicense(name: String?, url: String?): String {
    val u = url?.lowercase().orEmpty()
    val n = name?.lowercase().orEmpty()
    return when {
        u.contains("apache.org/licenses/license-2.0") || n.contains("apache license") && n.contains("2") ->
            "Apache-2.0"
        u.contains("opensource.org/licenses/mit") || n == "mit license" -> "MIT"
        u.contains("isc") || n == "isc license" -> "ISC"
        u.contains("bsd-2-clause") || n.contains("bsd 2-clause") -> "BSD-2-Clause"
        u.contains("bsd-3-clause") || n.contains("bsd 3-clause") -> "BSD-3-Clause"
        u.contains("0bsd") -> "0BSD"
        u.contains("ofl-1.1") || n.contains("open font license") -> "OFL-1.1"
        u.contains("epl-v10") || u.contains("epl-1.0") || n.contains("eclipse public license - v 1.0") ||
            n.contains("eclipse public license - v1.0") -> "EPL-1.0"
        u.contains("epl-v20") || u.contains("epl-2.0") || n.contains("eclipse public license - v 2.0") -> "EPL-2.0"
        n.contains("android software development kit") -> "Android-SDK"
        else -> "UNKNOWN(${name ?: url ?: "none"})"
    }
}

fun pomLicenses(file: java.io.File): List<Pair<String?, String?>> {
    return runCatching {
        val factory = DocumentBuilderFactory.newInstance()
        factory.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false)
        factory.setFeature("http://xml.org/sax/features/external-general-entities", false)
        factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false)
        val document = factory.newDocumentBuilder().parse(file)
        val licenses = document.getElementsByTagName("license")
        (0 until licenses.length).map { index ->
            val element = licenses.item(index) as Element
            val name = element.getElementsByTagName("name").item(0)?.textContent?.trim()
            val url = element.getElementsByTagName("url").item(0)?.textContent?.trim()
            name to url
        }.ifEmpty { listOf(null to null) }
    }.getOrElse { listOf(null to null) }
}

val checkLicenses by tasks.registering {
    group = "verification"
    description = "Fails when an Android runtime dependency has an unapproved licence."
    doLast {
        val configurations = listOf("releaseRuntimeClasspath" to false, "debugUnitTestRuntimeClasspath" to true)
        val violations = mutableListOf<String>()
        val seen = mutableSetOf<String>()
        val exceptionsUsed = mutableSetOf<String>()

        for ((configurationName, testOnly) in configurations) {
            val configuration = project.configurations.getByName(configurationName)
            val components = configuration.incoming.resolutionResult.allComponents
                .mapNotNull { it.id as? ModuleComponentIdentifier }
                .filter { "${it.group}:${it.module}" !in seen }
            components.forEach { seen.add("${it.group}:${it.module}") }
            if (components.isEmpty()) continue

            val query = project.dependencies.createArtifactResolutionQuery()
                .forComponents(components)
                .withArtifacts(MavenModule::class.java, MavenPomArtifact::class.java)
                .execute()

            for (result in query.resolvedComponents) {
                val id = result.id as? ModuleComponentIdentifier ?: continue
                val coordinate = "${id.group}:${id.module}:${id.version}"
                val poms = result.getArtifacts(MavenPomArtifact::class.java)
                    .filterIsInstance<ResolvedArtifactResult>()
                    .map { it.file }
                val licenses = poms.flatMap { pomLicenses(it) }
                val normalized = licenses.map { normalizeLicense(it.first, it.second) }.distinct()
                val allowed = normalized.filter {
                    it in approvedLicenses || (testOnly && it in testOnlyLicenses) || it in licensedExceptions
                }
                if (allowed.isNotEmpty()) {
                    allowed.filter { it in licensedExceptions }.forEach {
                        exceptionsUsed.add("$it — ${licensedExceptions[it]}")
                    }
                    continue
                }
                val coordinateNote = coordinateExceptions[coordinate]
                if (coordinateNote != null) {
                    exceptionsUsed.add("$coordinate — $coordinateNote")
                    continue
                }
                violations.add(
                    "$coordinate [${if (testOnly) "test" else "release"}] -> " +
                        (if (normalized.isEmpty()) "no licence declared" else normalized.joinToString(", ")),
                )
            }
        }

        exceptionsUsed.sorted().forEach { license ->
            logger.lifecycle("license exception used: $license")
        }
        if (violations.isNotEmpty()) {
            violations.sorted().forEach { logger.error("  $it") }
            throw GradleException(
                "Unapproved Android dependency licences: ${violations.size}. " +
                    "Replace the dependency or add a reviewed exception in app/build.gradle.kts.",
            )
        }
        logger.lifecycle("Android licence gate passed for ${seen.size} modules")
    }
}

// ---------------------------------------------------------------------------
// Release guard
//
// assembleRelease, bundleRelease and installRelease fail before doing any work when
// there is no usable signing key or when the API base is not https. Failing here is
// the point: an unsigned or debug-signed "release" looks finished and is not.
// ---------------------------------------------------------------------------
val verifyReleaseSigning by tasks.registering {
    group = "verification"
    description = "Fails when a release build has no signing key or targets a cleartext API."
    doLast {
        val problems = mutableListOf<String>()
        if (releaseSigningProblem != null) {
            problems.add(
                "Release signing: $releaseSigningProblem. Set VAANI_KEYSTORE_PATH, " +
                    "VAANI_KEYSTORE_PASSWORD, VAANI_KEY_ALIAS and VAANI_KEY_PASSWORD in the environment; " +
                    "the debug key is never used as a fallback.",
            )
        }
        if (!apiBase.startsWith("https://")) {
            problems.add(
                "Release builds need -PvaaniApiBase=https://<host>/api/v1 ; the current value $apiBase is the " +
                    "emulator-only http alias and release builds block cleartext.",
            )
        }
        if (problems.isNotEmpty()) throw GradleException(problems.joinToString("\n"))
    }
}

tasks.matching { it.name in setOf("assembleRelease", "bundleRelease", "installRelease") }.configureEach {
    dependsOn(verifyReleaseSigning)
}

tasks.named("check") { dependsOn(checkLicenses) }
