// STUB (Task 1): writes the project title and summary as text. The panel stream replaces this.

export function createPanel({ root, imageUrl } = {}) {
  return {
    showProject(p) {
      if (!root) return;
      root.textContent = '';
      if (!p) return;
      const h = document.createElement('h2');
      h.textContent = p.title;
      const s = document.createElement('p');
      s.textContent = p.summary;
      root.append(h, s);
    },
  };
}
