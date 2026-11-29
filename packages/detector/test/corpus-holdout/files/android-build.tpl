android {
    signingConfigs {
        create("release") {
            storeFile = file("release.jks")
            storePassword = "<<secret:password-short:high>>"
            keyAlias = "upload"
            keyPassword = providers.gradleProperty("KEY_PASSWORD").get()
        }
    }
    defaultConfig {
        buildConfigField("String", "MAPS_API_KEY", "\"<<secret:google-api-key:medium>>\"")
    }
}
