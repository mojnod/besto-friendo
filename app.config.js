const { existsSync } = require("fs");
const { withGradleProperties } = require("expo/config-plugins");

// R8 on this app needs more than Gradle's default 512 MB of Metaspace: the first local release build died with
// "OutOfMemoryError: Metaspace" and passed with these limits (docs/release-testing.md). EAS regenerates android/, so
// the limits are set here rather than in android/gradle.properties.
const JVM_ARGS = "-Xmx4096m -XX:MaxMetaspaceSize=1536m -XX:+HeapDumpOnOutOfMemoryError -Dfile.encoding=UTF-8";
const withGradleMemory = (config) => withGradleProperties(config, (mod) => {
  mod.modResults = mod.modResults.filter((item) => !(item.type === "property" && item.key === "org.gradle.jvmargs"));
  mod.modResults.push({ type: "property", key: "org.gradle.jvmargs", value: JVM_ARGS });
  return mod;
});

/**
 * Every release build (store and preview) runs R8: unused Java code and resources are removed and
 * the rest optimized, which makes the app's code much smaller and starts it faster. Play Console
 * rated the store build's code optimization "Low" without it. Development builds are debug builds,
 * which R8 never touches.
 *
 * Test builds (the "preview" profile in eas.json sets SMALL_APK) are also made for one chip
 * type only (arm64, which covers nearly every current Android phone). Store builds support every device.
 *
 * There is no push server and no Firebase: the only notifications are episode alerts the phone schedules
 * for itself (expo-notifications, local only).
 *
 * Over-the-air updates are signed once ./certs/certificate.pem is in the repository: a build made with it runs only
 * updates signed by the matching private key, so someone who got into the Expo account still could not push code to
 * phones. The private key never goes in git (README, "Signing updates").
 */
module.exports = ({ config }) => {
  const updates = existsSync("./certs/certificate.pem")
    ? { ...config.updates, codeSigningCertificate: "./certs/certificate.pem", codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" } }
    : config.updates;
  const android = {
    enableMinifyInReleaseBuilds: true,
    enableShrinkResourcesInReleaseBuilds: true,
    ...(process.env.SMALL_APK === "1" ? { buildArchs: ["arm64-v8a"] } : {}),
  };
  return withGradleMemory({
    ...config,
    updates,
    plugins: [...(config.plugins ?? []), ["expo-build-properties", { android }]],
  });
};
