import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, PanResponder, Pressable, ScrollView, Text, View } from "react-native";
import { Icon, useUI } from "../design/ui";
import { reorderSection, sectionDropIndex, sectionScrollStep } from "../design/section-order";

export type SectionOrderRow = { key: string; label: string; shown: boolean; detail?: string };
type Props<T extends SectionOrderRow> = {
  rows: T[];
  onReorder: (rows: T[]) => void;
  onToggle: (key: T["key"]) => void;
  onEdit?: (key: T["key"]) => void;
  editable?: (row: T) => boolean;
  expandedKey?: string | null;
  renderDetails?: (row: T) => ReactNode;
  disabled?: boolean;
  header?: ReactNode;
  footer?: ReactNode;
  bottomInset?: number;
  onDraggingChange?: (dragging: boolean) => void;
};
type Drag = { key: string; from: number; to: number; heights: number[]; startY: number; pointerY: number; startScroll: number; delta: number };
const GAP = 10;

/** Shared visibility cards. Only the handle captures a drag, leaving edits, checkboxes and scrolling independent. */
export function SectionOrderList<T extends SectionOrderRow>({ rows, onReorder, onToggle, onEdit, editable, expandedKey, renderDetails, disabled = false, header, footer, bottomInset = 0, onDraggingChange }: Props<T>) {
  const { c, s } = useUI();
  const scroll = useRef<ScrollView>(null);
  const viewport = useRef<View>(null);
  const bounds = useRef({ top: 0, height: 0, contentHeight: 0, offset: 0 });
  const heights = useRef(new Map<string, number>());
  const session = useRef<Drag | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); }, []);

  function refresh() {
    const active = session.current;
    if (!active) return;
    active.delta = active.pointerY - active.startY + bounds.current.offset - active.startScroll;
    const min = -active.heights.slice(0, active.from).reduce((sum, height) => sum + height + GAP, 0);
    const max = active.heights.slice(active.from + 1).reduce((sum, height) => sum + height + GAP, 0);
    active.delta = Math.max(min, Math.min(max, active.delta));
    active.to = sectionDropIndex(active.heights, active.from, active.delta, GAP);
    setDrag({ ...active });
  }
  function start(key: string, y: number) {
    if (disabled || session.current || rows.some((row) => !heights.current.has(row.key))) return;
    const from = rows.findIndex((row) => row.key === key);
    session.current = { key, from, to: from, heights: rows.map((row) => heights.current.get(row.key)!), startY: y, pointerY: y, startScroll: bounds.current.offset, delta: 0 };
    setDrag({ ...session.current });
    onDraggingChange?.(true);
    viewport.current?.measureInWindow((_x, top, _width, height) => { bounds.current.top = top; bounds.current.height = height; });
    timer.current = setInterval(() => {
      const active = session.current;
      if (!active) return;
      const box = bounds.current;
      const next = Math.max(0, Math.min(Math.max(0, box.contentHeight - box.height), box.offset + sectionScrollStep(active.pointerY, box.top, box.height)));
      if (next === box.offset) return;
      box.offset = next;
      scroll.current?.scrollTo({ y: next, animated: false });
      refresh();
    }, 16);
  }
  function move(y: number) {
    if (!session.current) return;
    session.current.pointerY = y;
    refresh();
  }
  function finish(commit: boolean) {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    const active = session.current;
    session.current = null;
    setDrag(null);
    onDraggingChange?.(false);
    if (commit && active && active.from !== active.to) {
      onReorder(reorderSection(rows, active.from, active.to));
      AccessibilityInfo.announceForAccessibility(`${rows[active.from].label} moved to position ${active.to + 1} of ${rows.length}`);
    }
  }
  function moveAccessible(index: number, by: number) {
    const to = index + by;
    if (disabled || to < 0 || to >= rows.length) return;
    onReorder(reorderSection(rows, index, to));
    AccessibilityInfo.announceForAccessibility(`${rows[index].label} moved to position ${to + 1} of ${rows.length}`);
  }
  return <View ref={viewport} style={{ flex: 1 }} onLayout={() => {
    if (session.current) finish(false);
    viewport.current?.measureInWindow((_x, top, _width, height) => { bounds.current.top = top; bounds.current.height = height; });
  }}>
    <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" scrollEnabled={!drag} removeClippedSubviews={false} showsVerticalScrollIndicator={false}
      onScroll={(event) => { if (!session.current) bounds.current.offset = event.nativeEvent.contentOffset.y; }} scrollEventThrottle={16}
      onContentSizeChange={(_width, height) => { bounds.current.contentHeight = height; }}
      contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: bottomInset + 32, gap: GAP, maxWidth: 620, width: "100%", alignSelf: "center" }}>
      {header}
      <Text style={[s.small, { fontSize: 12, marginBottom: 4 }]}>Drag the handles to reorder. Uncheck a section to hide it.</Text>
      {rows.map((row, index) => {
        const active = drag?.key === row.key;
        let translateY = active ? drag.delta : 0;
        if (drag && !active && index > drag.from && index <= drag.to) translateY = -(drag.heights[drag.from] + GAP);
        if (drag && !active && index < drag.from && index >= drag.to) translateY = drag.heights[drag.from] + GAP;
        const canEdit = editable?.(row) ?? false;
        const expanded = expandedKey === row.key;
        return <View key={row.key} onLayout={(event) => { heights.current.set(row.key, event.nativeEvent.layout.height); }}
          style={{ borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: active ? c.accent : "transparent", zIndex: active ? 10 : 0, elevation: active ? 8 : 0, transform: [{ translateY }, { scale: active ? 1.02 : 1 }] }}>
          <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", paddingLeft: 4, paddingRight: 4 }}>
            <Pressable accessibilityRole="checkbox" accessibilityLabel={`Show ${row.label}`} accessibilityState={{ checked: row.shown, disabled }} disabled={disabled}
              onPress={() => onToggle(row.key)} style={{ width: 44, minHeight: 48, alignItems: "center", justifyContent: "center" }}>
              <Icon name={row.shown ? "checkbox" : "square-outline"} size={24} color={row.shown ? c.accent : c.muted} />
            </Pressable>
            <Pressable accessibilityRole={canEdit ? "button" : undefined} accessibilityLabel={canEdit ? `${expanded ? "Close" : "Edit"} ${row.label}` : row.label}
              accessibilityState={canEdit ? { expanded, disabled } : undefined} disabled={!canEdit || disabled}
              onPress={() => onEdit?.(row.key)} style={({ pressed }) => ({ flex: 1, minHeight: 56, paddingVertical: 10, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
              <Text style={[s.cardTitle, { fontSize: 15, color: row.shown ? c.text : c.muted }]}>{row.label}</Text>
              {!!row.detail && <Text style={[s.small, { fontSize: 12 }]}>{row.detail}</Text>}
            </Pressable>
            {canEdit && <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${row.label}`} disabled={disabled} onPress={() => onEdit?.(row.key)}
              style={{ width: 40, height: 48, alignItems: "center", justifyContent: "center" }}>
              <Icon name={expanded ? "chevron-up-circle" : "create-outline"} size={19} color={expanded ? c.accent : c.muted} />
            </Pressable>}
            <DragHandle label={row.label} index={index} count={rows.length} disabled={disabled} active={active}
              onStart={(y) => start(row.key, y)} onMove={move} onFinish={finish} onAdjust={(by) => moveAccessible(index, by)} />
          </View>
          {expanded && <View style={{ paddingHorizontal: 12, paddingBottom: 14, paddingTop: 12, gap: 10, borderTopWidth: 1, borderTopColor: c.border }}>{renderDetails?.(row)}</View>}
        </View>;
      })}
      {footer}
    </ScrollView>
  </View>;
}

function DragHandle({ label, index, count, disabled, active, ...callbacks }: { label: string; index: number; count: number; disabled: boolean; active: boolean; onStart: (y: number) => void; onMove: (y: number) => void; onFinish: (commit: boolean) => void; onAdjust: (by: number) => void }) {
  const { c } = useUI();
  const latest = useRef({ disabled, ...callbacks });
  useEffect(() => { latest.current = { disabled, ...callbacks }; });
  // PanResponder stores these event callbacks; it does not invoke them during render.
  // eslint-disable-next-line react-hooks/refs
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !latest.current.disabled,
    onPanResponderGrant: (_event, gesture) => latest.current.onStart(gesture.y0),
    onPanResponderMove: (_event, gesture) => latest.current.onMove(gesture.moveY),
    onPanResponderRelease: () => latest.current.onFinish(true),
    onPanResponderTerminate: () => latest.current.onFinish(false),
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
  }), []);
  return <View {...responder.panHandlers} accessible accessibilityRole="adjustable" accessibilityLabel={`Reorder ${label}`}
    accessibilityHint="Drag up or down, or use the move up and move down accessibility actions."
    accessibilityState={{ disabled }} accessibilityValue={{ min: 1, max: count, now: index + 1, text: `Position ${index + 1} of ${count}` }}
    accessibilityActions={[{ name: "decrement", label: "Move up" }, { name: "increment", label: "Move down" }]}
    onAccessibilityAction={(event) => { if (event.nativeEvent.actionName === "increment") callbacks.onAdjust(1); else if (event.nativeEvent.actionName === "decrement") callbacks.onAdjust(-1); }}
    style={{ width: 44, height: 56, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.4 : 1 }}>
    <Icon name="reorder-three-outline" size={26} color={active ? c.accent : c.muted} />
  </View>;
}
