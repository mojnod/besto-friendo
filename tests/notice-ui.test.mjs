import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const source = fs.readFileSync('src/components/app-ui.tsx', 'utf8');
const component = source.slice(source.indexOf('export function Notice()'), source.indexOf('export const PosterRail'));
const code = ts.transpileModule(component, {compilerOptions: {module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX}}).outputText;
function harness() {
 const hooks = [], shared = [], animations = [];
 let index = 0, sharedIndex = 0, generation = 0, dismissed = 0, notice = null;
 const jsx = (type, props) => ({type, props});
 const pan = {};
 for (const method of ['activeOffsetX', 'failOffsetY', 'onUpdate', 'onFinalize']) {
   pan[method] = value => {pan[method + 'Value'] = value; return pan;};
 }
 const context = {exports: {}, require: () => ({jsx, jsxs: jsx}),
  useState: initial => {const slot=index++; if(!(slot in hooks)) hooks[slot]=initial; return [hooks[slot], value=>{hooks[slot]=typeof value==='function'?value(hooks[slot]):value;}];},
  useRef: initial => {const slot=index++; if(!(slot in hooks)) hooks[slot]={current:initial};return hooks[slot];},
  useEffect: () => {}, useNotices: () => notice,
  useNoticeActions: () => ({showNotice: () => {}, dismissNotice: id => {if (id === undefined || id === generation) dismissed++;}, pauseNotice: () => {const serial=generation;return ()=>serial===generation;}}),
  useUI: () => ({c:{},s:{small:{}}}), useReducedMotion: () => true, useSafeAreaInsets: () => ({bottom:0}),
  useWindowDimensions: () => ({width: 360}),
  Gesture: {Pan: () => pan}, GestureDetector: 'GestureDetector',
  useSharedValue: value => shared[sharedIndex++] ?? (shared[sharedIndex - 1] = {value, set(next) {this.value = next;}}),
  withTiming: (to, _settings, done) => {animations.push({to, done}); return to;},
  scheduleOnRN: (fn, ...args) => fn(...args), useAnimatedStyle: styles => styles(),
   Animated: {Value: class {},View:'AnimatedView'}, Reanimated: {View:'SwipeView'}, View:'View', Text:'Text', Pressable:'Pressable', Icon:'Icon', FloatingGlass: 'FloatingGlass'};
 vm.runInNewContext(code,context);
 const find = node => {if(!node || typeof node !== 'object')return null;if(node.type==='Pressable') return node;
  for(const child of [node.props?.children].flat(Infinity)){const found=find(child);if(found)return found;}return null;};
 return {
   show: action => {notice={notice:'Saved',noticeId:++generation,noticeUndo:action};},
   render: () => {index=0; sharedIndex=0; return find(context.exports.Notice());},
   drag: translationX => pan.onUpdateValue({translationX}),
   release: (translationX, velocityX=0, success=true) => pan.onFinalizeValue({translationX, velocityX},success),
   offset: () => shared[0].value, animations, dismissed: () => dismissed,
 };
}
const flush = async () => {await Promise.resolve();await Promise.resolve();};
test('actual Undo handler blocks duplicate taps before React rerenders', async () => {
 const h=harness();let resolve,calls=0;const action=()=>{calls++;return new Promise(done=>{resolve=done;});};h.show(action);
 const button=h.render();button.props.onPress();button.props.onPress();assert.equal(calls,1);assert.equal(h.render().props.disabled,true);
 resolve();await flush();assert.equal(h.dismissed(),1);
});
test('an older pending Undo does not block or dismiss a replacement action', async () => {
 const h=harness();let first,second;h.show(()=>new Promise(resolve=>{first=resolve;}));h.render().props.onPress();
 h.show(()=>new Promise(resolve=>{second=resolve;}));const next=h.render();assert.equal(next.props.disabled,false);next.props.onPress();
 first();await flush();assert.equal(h.dismissed(),0);assert.equal(h.render().props.disabled,true);
 second();await flush();assert.equal(h.dismissed(),1);
});
test('the update bubble follows the finger, then returns after a short or cancelled swipe', () => {
 const h = harness();
 h.show(); h.render();
 h.drag(28); assert.equal(h.offset(), 28);
 h.release(28); assert.equal(h.offset(), 0);
 h.drag(-80); assert.equal(h.offset(), -80);
 h.release(-80, 0, false); assert.equal(h.offset(), 0);
 assert.equal(h.dismissed(), 0);
});
test('swiping left or flinging right dismisses the update bubble after it slides out', () => {
 for (const [distance, velocity, edge] of [[-72, 0, -360], [24, 800, 360]]) {
   const h = harness();
   h.show(); h.render();
   h.release(distance, velocity);
   assert.equal(h.offset(), edge);
   assert.equal(h.dismissed(), 0);
   h.animations.at(-1).done(true);
   assert.equal(h.dismissed(), 1);
 }
});
test('a completed swipe from an old bubble cannot dismiss an identical newer update', () => {
 const h = harness();
 h.show(); h.render();
 h.release(-80);
 const animation = h.animations.at(-1);
 h.show(); h.render();
 animation.done(true);
 assert.equal(h.dismissed(), 0);
});
