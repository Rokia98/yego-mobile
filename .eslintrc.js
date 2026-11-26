// Configuration ESLint standard d'Expo (règles React, hooks, TypeScript).
module.exports = {
  root: true,
  extends: ['expo'],
  ignorePatterns: ['node_modules/', 'dist/', '.expo/'],
  rules: {
    // Règles destinées au React Compiler, qui n'est pas activé dans ce projet
    // (pas d'`experiments.reactCompiler` dans app.json). Elles signalent
    // notamment `useRef(new Animated.Value(0)).current`, l'usage standard
    // d'Animated en React Native.
    'react-hooks/refs': 'off',
    'react-hooks/set-state-in-effect': 'off',
    'react-hooks/preserve-manual-memoization': 'off',
    // Faux positif sur les enums réexportés par expo-notifications
    // (AndroidImportance) ; TypeScript vérifie déjà ces imports.
    'import/namespace': 'off',
  },
};
