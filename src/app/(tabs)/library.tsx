import { useLocalSearchParams } from "expo-router";
import { LibraryGrid } from "../../components/library-grid";

export default function Library() {
  const { status } = useLocalSearchParams<{ status?: string }>();
  // The list inside is the blur target (for the navbar and the library's own header), not the whole page: the header
  // sits outside it, since a blur cannot draw over the view it is blurring.
  return <LibraryGrid initialStatus={status} />;
}
