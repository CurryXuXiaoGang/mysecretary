// 备注里 https:// 开头的能点，在新标签页打开；别的原样。到空白或中文标点为止，和手机 notes_text.dart 一样
const LINK = /(https:\/\/[^\s，。、；：！？（）《》「」『』【】]+)/;

export const NotesText = ({ text }: { text: string }) => (
  <p className="notes">{text.split(LINK).map((part, i) => (i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : part))}</p>
);
