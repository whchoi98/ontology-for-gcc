// ESLint flat config. `next lint` is gone in Next.js 16; run `npm run lint` (= `eslint .`).
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  ...nextVitals,
  ...nextTs,
  {
    // eslint-plugin-react-hooks v7 ships React Compiler readiness rules. The
    // compiler is not enabled and the fetch-in-effect code predates the rules:
    // visible as warnings, not errors.
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/immutability': 'warn',
    },
  },
  // .next, node_modules and graphify output are generated.
  { ignores: ['.next/**', 'out/**', 'build/**', 'next-env.d.ts', 'public/codegraph/**'] },
];

export default config;
