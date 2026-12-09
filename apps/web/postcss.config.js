import presetEnv from 'postcss-preset-env';

// Navegadores antigos (ex.: o do Q5): CSS com as variáveis e as cores já resolvidas
// ao lado da versão moderna, que continua valendo onde é entendida.
export default {
  plugins: [presetEnv({ browsers: ['chrome >= 49', 'firefox >= 52', 'safari >= 11'], stage: 2, features: { 'custom-properties': { preserve: true } } })],
};
