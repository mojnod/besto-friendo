import { requireOptionalNativeModule } from "expo";

type BestoAppIconModule = {
  getIcon(): string;
  setIcon(name: string): string;
};

/** Missing in Expo Go, on the web and in a development build made before this module existed. */
export default requireOptionalNativeModule<BestoAppIconModule>("BestoAppIcon");
