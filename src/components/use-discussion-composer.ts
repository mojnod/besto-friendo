import { useEffect, useRef, useState } from "react";
import { Keyboard, type LayoutChangeEvent } from "react-native";

/** Keep drafts mounted and the list viewport stable while the discussion footer is hidden. */
export function useDiscussionComposer() {
  const [hidden, setHidden] = useState(false);
  const [height, setHeight] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function show() {
    clearTimeout(timer.current);
    setHidden(false);
  }
  function hide() {
    clearTimeout(timer.current);
    setHidden(true);
  }
  return {
    hidden, height, show,
    onLayout: (event: LayoutChangeEvent) => {
      const next = event.nativeEvent.layout.height;
      if (next > 0) setHeight(next);
    },
    scroll: {
      onScrollBeginDrag: () => { Keyboard.dismiss(); hide(); },
      // A fling starts just after the drag ends. Avoid flashing the editor between the two.
      onScrollEndDrag: () => { clearTimeout(timer.current); timer.current = setTimeout(show, 150); },
      onMomentumScrollBegin: hide,
      onMomentumScrollEnd: show,
    },
  };
}
