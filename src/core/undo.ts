/* core/undo.ts —— 可撤销操作栈（单步回退 + 提示条撤销）。
 *
 * 删除牌组、清空牌组、移出角色 / 行动牌、恢复历史快照、清空拥有 / 对局等操作
 * 过去要么直接生效、要么只有二次确认；误触后无法回头。这里提供一层很薄的
 * 操作日志：业务模块在变更前抓一份自己的快照，落盘后登记一个恢复闭包，
 * 由这里统一处理：
 *
 *   · recordUndo(提示, 标签, 恢复闭包) —— 顶部提示条带「撤销」按钮；
 *   · Ctrl/⌘+Z（非输入态）撤销最近一步；
 *   · 只允许撤销栈顶：执行新操作后，旧提示条上的「撤销」不会越过新操作
 *     去恢复旧快照（那会把之后的数据一起回滚），而是给出明确说明。
 *
 * 闭包自己负责恢复数据与刷新可见界面；恢复闭包抛错不影响其它操作。 */
import { actionToast, toast } from "./dom";

export interface UndoRecord {
  id: number;
  label: string;
  /** 提示条文案（仅供展示 / 调试） */
  message: string;
  run: () => void;
  done: boolean;
}

const MAX = 30;
const stack: UndoRecord[] = [];
let seq = 0;

/** 压入一条撤销记录；不自动弹提示条（需要用户可点的提示时用 recordUndo）。 */
export function pushUndo(label: string, run: () => void): UndoRecord {
  const rec: UndoRecord = { id: ++seq, label, message: label, run, done: false };
  stack.push(rec);
  if (stack.length > MAX) stack.shift();
  return rec;
}

/** 执行并弹出栈顶；没有可撤销项返回 null。 */
export function undoLast(): UndoRecord | null {
  while (stack.length) {
    const rec = stack.pop()!;
    if (rec.done) continue;
    rec.done = true;
    try { rec.run(); } catch (e) { toast("撤销失败：" + (e as Error).message, true); return null; }
    return rec;
  }
  return null;
}

/** 只撤销指定那条（提示条按钮）；它不是栈顶时拒绝，避免掩盖后续操作。 */
export function undoRecord(rec: UndoRecord | null | undefined): boolean {
  if (!rec || rec.done) return false;
  const top = stack[stack.length - 1];
  if (!top || top.id !== rec.id) {
    toast("该操作之后又有新的更改，只能撤销最近一步", true);
    return false;
  }
  const done = undoLast();
  return !!done;
}

/** 当前栈（只读副本，供指令面板 / 测试）。 */
export function undoStack(): Array<{ label: string; message: string }> {
  return stack.filter(x => !x.done).map(x => ({ label: x.label, message: x.message }));
}
export function undoAvailable(): boolean {
  return stack.some(x => !x.done);
}
/** 清空撤销栈（测试隔离用）。 */
export function clearUndo(): void {
  stack.length = 0;
}

/** 业务入口：登记撤销闭包并弹一个带「撤销」按钮的提示条。 */
export function recordUndo(message: string, label: string, run: () => void): UndoRecord {
  const rec = pushUndo(label, run);
  rec.message = message;
  actionToast(message, "撤销", () => {
    if (undoRecord(rec)) toast(`已撤销：${label}`);
  });
  return rec;
}
