const fs = require("fs");
const path = require("path");
const { withAndroidColors, withAndroidManifest, withDangerousMod, AndroidConfig } = require("expo/config-plugins");

/**
 * Lets people choose the launcher icon (Settings → Appearance → App icon).
 *
 * Android has no alternate-icon API like iOS. Instead each icon is an <activity-alias> of MainActivity with its own
 * icon and the launcher intent filter, and exactly one alias is enabled at a time; modules/besto-app-icon flips them.
 * MainActivity keeps every other intent filter (links, notifications), so only the launcher entry moves.
 *
 * "default" is the icon Expo generates from app.json (the dark logo). The others are prebuilt mipmaps in `resDir`
 * (scripts/brand-art.py), named ic_launcher_<name>, ic_launcher_<name>_foreground and, for a themed (Android 13)
 * icon, ic_launcher_<name>_monochrome. A choice may set the colour behind its foreground; otherwise it shares the
 * default icon's. Names are lowercase with underscores, since they are also resource names.
 *
 * The alias names are part of the installed app: renaming one strands phones that picked it on the launcher entry of
 * an alias that no longer exists. Add choices; don't rename them.
 */
const ALIAS_PREFIX = ".MainActivity";
const LAUNCHER_ACTION = "android.intent.action.MAIN";
const LAUNCHER_CATEGORY = "android.intent.category.LAUNCHER";

const capitalize = (name) => name.charAt(0).toUpperCase() + name.slice(1);

function isLauncherFilter(filter) {
  return (filter.action ?? []).some((a) => a.$["android:name"] === LAUNCHER_ACTION)
    && (filter.category ?? []).some((c) => c.$["android:name"] === LAUNCHER_CATEGORY);
}

function launcherAlias(name, icon, roundIcon, enabled) {
  return {
    $: {
      "android:name": `${ALIAS_PREFIX}${capitalize(name)}`,
      "android:targetActivity": ".MainActivity",
      "android:enabled": enabled ? "true" : "false",
      "android:exported": "true",
      "android:icon": icon,
      "android:roundIcon": roundIcon,
    },
    "intent-filter": [{
      action: [{ $: { "android:name": LAUNCHER_ACTION } }],
      category: [{ $: { "android:name": LAUNCHER_CATEGORY } }],
    }],
  };
}

const withManifest = (config, choices) => withAndroidManifest(config, (mod) => {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
  const main = AndroidConfig.Manifest.getMainActivityOrThrow(mod.modResults);
  main["intent-filter"] = (main["intent-filter"] ?? []).filter((filter) => !isLauncherFilter(filter));
  const ours = new Set(["default", ...choices.map((c) => c.name)].map((n) => `${ALIAS_PREFIX}${capitalize(n)}`));
  application["activity-alias"] = [
    ...(application["activity-alias"] ?? []).filter((alias) => !ours.has(alias.$["android:name"])),
    launcherAlias("default", "@mipmap/ic_launcher", "@mipmap/ic_launcher_round", true),
    ...choices.map((c) => launcherAlias(c.name, `@mipmap/ic_launcher_${c.name}`, `@mipmap/ic_launcher_${c.name}`, false)),
  ];
  return mod;
});

const withColors = (config, choices) => withAndroidColors(config, (mod) => {
  for (const choice of choices.filter((c) => c.backgroundColor)) {
    mod.modResults = AndroidConfig.Colors.assignColorValue(mod.modResults, { name: `iconBackground${capitalize(choice.name)}`, value: choice.backgroundColor });
  }
  return mod;
});

const withResources = (config, resDir, choices) => withDangerousMod(config, ["android", async (mod) => {
  const res = path.join(mod.modRequest.platformProjectRoot, "app", "src", "main", "res");
  const source = path.resolve(mod.modRequest.projectRoot, resDir);
  const files = new Set();
  for (const folder of fs.readdirSync(source)) {
    const target = path.join(res, folder);
    fs.mkdirSync(target, { recursive: true });
    for (const file of fs.readdirSync(path.join(source, folder))) {
      fs.copyFileSync(path.join(source, folder, file), path.join(target, file));
      files.add(path.parse(file).name);
    }
  }
  const anydpi = path.join(res, "mipmap-anydpi-v26");
  fs.mkdirSync(anydpi, { recursive: true });
  for (const choice of choices) {
    const base = `ic_launcher_${choice.name}`;
    for (const needed of [base, `${base}_foreground`]) {
      if (!files.has(needed)) throw new Error(`with-app-icon-choices: ${resDir} has no ${needed}`);
    }
    const background = choice.backgroundColor ? `@color/iconBackground${capitalize(choice.name)}` : "@color/iconBackground";
    fs.writeFileSync(path.join(anydpi, `${base}.xml`), [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">',
      `    <background android:drawable="${background}"/>`,
      `    <foreground android:drawable="@mipmap/${base}_foreground"/>`,
      ...(files.has(`${base}_monochrome`) ? [`    <monochrome android:drawable="@mipmap/${base}_monochrome"/>`] : []),
      "</adaptive-icon>",
      "",
    ].join("\n"));
  }
  return mod;
}]);

module.exports = function withAppIconChoices(config, { resDir, choices = [] } = {}) {
  for (const choice of choices) {
    if (!/^[a-z][a-z0-9_]*$/.test(choice.name)) throw new Error(`with-app-icon-choices: "${choice.name}" must be lowercase letters, digits and underscores`);
  }
  config = withManifest(config, choices);
  config = withColors(config, choices);
  return withResources(config, resDir, choices);
};
