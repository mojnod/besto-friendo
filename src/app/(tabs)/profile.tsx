import { ProfileScreen } from "../../components/profile-screen";
import { ChromeBlurTarget } from "../../design/chrome-blur";

export default function Profile() {
  // The navbar blurs this page as it scrolls behind it.
  return <ChromeBlurTarget><ProfileScreen /></ChromeBlurTarget>;
}
