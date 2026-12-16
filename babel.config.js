// babel-preset-expo bringt den Worklets-Plugin (Reanimated) mit; inline-import lädt die Drizzle-Migrationen (.sql).
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};
