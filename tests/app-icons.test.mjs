import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadModule, reactMock, jsxRuntime } from "./helpers/chart-mocks.mjs";

const assets = {
  "../../assets/icons/octicons/paper-airplane-24.svg": "PaperAirplane24",
  "../../assets/icons/octicons/cursor-24.svg": "Cursor24",
  "../../assets/icons/octicons/library-24.svg": "Library24",
  ...Object.fromEntries(["smiley", "smiley-frown", "smiley-frustrated", "smiley-grin", "smiley-neutral"].map(name => [`../../assets/icons/octicons/${name}-16.svg`, name])),
};
const icons = loadModule("src/design/icon-map.ts", assets);
const octicons = JSON.parse(fs.readFileSync("node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Octicons.json", "utf8"));
const brands = JSON.parse(fs.readFileSync("node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json", "utf8"));
const colors = { icon: "#AABBCC", text: "#FFFFFF" };
const { Icon } = loadModule("src/design/ui.tsx", {
  react: reactMock, "react/jsx-runtime": jsxRuntime,
  "react-native": { View: "View", StyleSheet: { create: value => value } },
  "expo-image": { Image: "Image" },
  "@expo/vector-icons/Octicons": "Octicons", "@expo/vector-icons/Ionicons": "BrandIcon",
  "./icon-map": icons, "./theme": { useTheme: () => ({ colors }) },
});

test("every interface icon resolves to Octicons artwork with its size, color and layout preserved", () => {
  for (const [name, glyph] of Object.entries(icons.ICON_GLYPHS)) {
    assert.ok(Number.isInteger(octicons[glyph]), `${name} must map to a bundled glyph`);
    const style = { lineHeight: 26, includeFontPadding: false };
    const rendered = Icon({ name, size: 24, color: "#FFCA4B", style });
    assert.equal(rendered.type, "Octicons");
    assert.equal(rendered.props.name, glyph);
    assert.equal(rendered.props.color, "#FFCA4B");
    assert.equal(rendered.props.size, 24);
    if (icons.ICON_ROTATIONS[name]) {
      assert.equal(rendered.props.style[0], style);
      assert.equal(rendered.props.style[1].transform[0].rotate, "90deg");
    } else assert.equal(rendered.props.style, style);
  }
  for (const [name, asset] of Object.entries(icons.ICON_ASSETS)) {
    const style = { marginLeft: 2, opacity: 0.7 };
    const rendered = Icon({ name, size: 24, color: "#FFCA4B", style });
    assert.equal(rendered.type, "View");
    assert.equal(rendered.props.style[0].width, 24);
    assert.equal(rendered.props.style[0].height, 24);
    assert.equal(rendered.props.style[1], style);
    const artwork = rendered.props.children;
    assert.equal(artwork.type, "Image");
    assert.equal(artwork.props.source, asset);
    assert.equal(artwork.props.style.tintColor, "#FFCA4B");
    assert.equal(artwork.props.style.width, 24);
    assert.equal(artwork.props.style.height, 24);
    assert.equal(artwork.props.transition, 0);
  }
  assert.equal(Icon({ name: "add" }).props.color, colors.icon);
});

test("SVG artwork is bundled at its native optical size", () => {
  for (const file of Object.keys(assets)) {
    const svg = fs.readFileSync(`src/design/${file}`, "utf8");
    const size = file.endsWith("-16.svg") ? 16 : 24;
    assert.ok(svg.includes(`viewBox="0 0 ${size} ${size}"`));
    assert.doesNotMatch(svg, /https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
  }
  const artwork = Icon({ name: "paper-plane", size: 23 }).props.children;
  assert.equal(artwork.props.style.width, 23);
  assert.equal(artwork.props.style.height, 23);
  assert.equal(artwork.props.style.tintColor, colors.icon);
  assert.equal(Icon({ name: "cursor" }).props.children.props.source, "Cursor24");
  assert.equal(Icon({ name: "send" }).props.children.props.source, "PaperAirplane24");
  assert.equal(Icon({ name: "library" }).props.children.props.source, "Library24");
  assert.equal(Icon({ name: "library-outline" }).props.children.props.source, "Library24");
});

test("selected controls use filled glyphs when the family supplies them", () => {
  for (const [active, inactive] of [["home", "home-outline"], ["person", "person-outline"], ["heart", "heart-outline"], ["star", "star-outline"], ["bookmark", "bookmark-outline"], ["notifications", "notifications-outline"], ["checkmark-circle", "checkmark-circle-outline"]]) {
    assert.notEqual(Icon({ name: active }).props.name, Icon({ name: inactive }).props.name, active);
  }
  assert.equal(Icon({ name: "radio-button-on" }).props.name, "check-circle-fill");
  assert.equal(Icon({ name: "radio-button-off" }).props.name, "circle");
  assert.equal(Icon({ name: "checkbox" }).props.name, "checkbox");
  assert.equal(Icon({ name: "square-outline" }).props.name, "square");
});

test("vertical menus and swap controls retain their orientation", () => {
  for (const name of ["ellipsis-vertical", "swap-vertical", "swap-vertical-outline"]) {
    const rendered = Icon({ name });
    assert.equal(rendered.props.style[1].transform[0].rotate, "90deg");
  }
  assert.equal(Icon({ name: "ellipsis-horizontal" }).props.style, undefined);
});

test("provider and social brand logos retain their original glyphs", () => {
  for (const name of Object.keys(icons.BRAND_ICONS)) {
    const rendered = Icon({ name, color: "white" });
    assert.equal(rendered.type, "BrandIcon");
    assert.equal(rendered.props.name, name);
    assert.ok(Number.isInteger(brands[name]));
  }
  assert.equal(icons.isBrandIcon("heart"), false);
});
