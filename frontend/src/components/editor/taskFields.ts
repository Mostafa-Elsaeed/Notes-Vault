// The fields of a task in any note, "!Priority:High", as small coloured labels. A press on one offers its other values.

import { startCompletion } from "@codemirror/autocomplete";
import type { EditorState } from "@codemirror/state";
import { type EditorView, WidgetType } from "@codemirror/view";
import { type Field, fieldClass, fieldsIn, shownValue } from "@/lib/tasks/fields";

export class FieldWidget extends WidgetType {
  constructor(readonly field: Field) {
    super();
  }
  eq({ field }: FieldWidget) {
    return field.kind === this.field.kind && field.value === this.field.value && field.to - field.valueFrom === this.field.to - this.field.valueFrom;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("span");
    el.className = fieldClass(this.field);
    el.title = `Change: ${this.field.name}`;
    const name = document.createElement("span");
    name.className = "task-field-name";
    name.textContent = this.field.name;
    el.append(name, shownValue(this.field));
    el.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const field = fieldAt(view.state, view.posAtDOM(el));
      if (!field || view.state.readOnly) return;
      view.focus();
      view.dispatch({ selection: { anchor: field.valueFrom, head: field.to } });
      startCompletion(view);
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

/** The field at a place, with its place in the note. */
export function fieldAt(state: EditorState, pos: number): Field | null {
  const line = state.doc.lineAt(pos);
  const field = fieldsIn(line.text).find((f) => line.from + f.from <= pos && line.from + f.to >= pos);
  return field ? { ...field, from: line.from + field.from, to: line.from + field.to, valueFrom: line.from + field.valueFrom } : null;
}
