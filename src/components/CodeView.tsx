import CodeMirror from "@uiw/react-codemirror";
import { json } from "@codemirror/lang-json";
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

const theme = EditorView.theme(
  {
    "&": { backgroundColor: "transparent", color: "#e3eae6", fontSize: "13px", height: "100%" },
    ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "var(--code-line)" },
    ".cm-content": { padding: "10px 0", caretColor: "var(--color-accent-soft)" },
    ".cm-gutters": { backgroundColor: "transparent", border: "none", color: "#4a5852" },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 16px", minWidth: "40px" },
    ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--color-accent) 5%, transparent)" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--color-accent-soft)" },
    "&.cm-focused": { outline: "none" },
    ".cm-cursor": { borderLeftColor: "var(--color-accent-soft)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
      backgroundColor: "color-mix(in srgb, var(--color-accent) 24%, transparent) !important",
    },
    ".cm-matchingBracket": { backgroundColor: "color-mix(in srgb, var(--color-accent) 20%, transparent)", outline: "none" },
  },
  { dark: true },
);

const highlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: t.propertyName, color: "#d6e4dc" },
    { tag: t.string, color: "var(--color-accent-soft)" },
    { tag: t.number, color: "#fbbf24" },
    { tag: [t.bool, t.null], color: "#7dd3fc" },
    { tag: [t.punctuation, t.brace, t.squareBracket, t.separator], color: "#7f8f88" },
  ]),
);

interface Props {
  value: string;
  onChange?: (v: string) => void;
  readOnly?: boolean;
  language?: "json" | "text";
  placeholder?: string;
}

export function CodeView({ value, onChange, readOnly, language = "json", placeholder }: Props) {
  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      readOnly={readOnly}
      editable={!readOnly}
      placeholder={placeholder}
      theme={theme}
      height="100%"
      className="h-full"
      extensions={[highlight, EditorView.lineWrapping, ...(language === "json" ? [json()] : [])]}
      basicSetup={{
        foldGutter: false,
        highlightActiveLine: !readOnly,
        highlightActiveLineGutter: !readOnly,
        autocompletion: false,
        searchKeymap: true,
      }}
    />
  );
}
