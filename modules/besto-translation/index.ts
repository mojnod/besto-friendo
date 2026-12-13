import { requireOptionalNativeModule } from "expo";
import type { TranslationProvider } from "../../src/data/translation/service";

export default requireOptionalNativeModule<TranslationProvider>("BestoTranslation");
