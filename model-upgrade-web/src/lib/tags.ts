/** A search field where each comma or Enter turns the typed text into a removable tag. */
export function tagField(input: HTMLInputElement, onChange: () => void): () => string {
  const box = input.parentElement!;
  const hint = input.placeholder;
  let tags: string[] = [];
  const query = () => [...tags, input.value].join(',');
  const paint = () => {
    box.querySelectorAll('.tag').forEach((el) => el.remove());
    for (const [i, t] of tags.entries()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tag';
      b.textContent = `${t}  \u00d7`;
      b.setAttribute('aria-label', `Remove ${t}`);
      b.addEventListener('click', () => { tags.splice(i, 1); paint(); onChange(); input.focus(); });
      box.insertBefore(b, input);
    }
    input.placeholder = tags.length ? 'add another\u2026' : hint;
  };
  const commit = (text: string) => {
    for (const t of text.split(',').map((x) => x.trim()).filter(Boolean)) if (!tags.includes(t)) tags.push(t);
  };
  input.addEventListener('input', () => {
    if (input.value.includes(',')) {
      const parts = input.value.split(',');
      const rest = parts.pop()!;
      commit(parts.join(','));
      input.value = rest.trimStart();
      paint();
    }
    onChange();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) { e.preventDefault(); commit(input.value); input.value = ''; paint(); onChange(); }
    else if (e.key === 'Backspace' && !input.value && tags.length) { tags.pop(); paint(); onChange(); }
    else if (e.key === 'Escape' && (tags.length || input.value)) { tags = []; input.value = ''; paint(); onChange(); }
  });
  box.addEventListener('click', (e) => { if (e.target === box) input.focus(); });
  return query;
}
