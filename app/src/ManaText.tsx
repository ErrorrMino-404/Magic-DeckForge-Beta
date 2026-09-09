import symbols from './mana-symbols.json';

const catalog: Record<string, { file: string; label: string }> = symbols;

/** Render known Magic symbols, preserving text and unsupported notation. */
export default function ManaText({ text }: { text: string }) {
  return <>{text.split(/(\{[^{}]+\})/g).map((part, index) => {
    const symbol = catalog[part];
    return symbol ? <img key={index} className="mana-symbol"
      src={`${import.meta.env.BASE_URL}mana/${symbol.file}`} alt={part} title={symbol.label} /> : part;
  })}</>;
}
