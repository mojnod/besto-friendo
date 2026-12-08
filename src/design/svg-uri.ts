/** An SVG document as a data URL. expo-image's Android data URL loader decodes base64 bytes, including SVG sources. */
export const svgUri = (svg: string) => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let encoded = "";
  for (let index = 0; index < svg.length; index += 3) {
    const bits = (svg.charCodeAt(index) << 16) | ((svg.charCodeAt(index + 1) || 0) << 8) | (svg.charCodeAt(index + 2) || 0);
    encoded += alphabet[(bits >>> 18) & 63] + alphabet[(bits >>> 12) & 63]
      + (index + 1 < svg.length ? alphabet[(bits >>> 6) & 63] : "=") + (index + 2 < svg.length ? alphabet[bits & 63] : "=");
  }
  return `data:image/svg+xml;base64,${encoded}`;
};
