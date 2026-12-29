import Prism from 'prismjs';

// Bind global Prism before any prismjs/components/* modules evaluate their side effects.
const globalScope = globalThis;
if (!globalScope.Prism) {
  globalScope.Prism = Prism;
}

if (typeof window !== 'undefined') {
  const windowScope = window;
  if (!windowScope.Prism) {
    windowScope.Prism = globalScope.Prism;
  }
}

export default globalScope.Prism || Prism;
