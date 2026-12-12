import Prism from 'prismjs';

// Bind global Prism before any prismjs/components/* modules evaluate their side effects.
const globalScope = globalThis as unknown as { Prism?: typeof Prism };
if (!globalScope.Prism) {
  globalScope.Prism = Prism;
}

if (typeof window !== 'undefined') {
  const windowScope = window as unknown as { Prism?: typeof Prism };
  if (!windowScope.Prism) {
    windowScope.Prism = globalScope.Prism;
  }
}

export default globalScope.Prism || Prism;
