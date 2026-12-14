module.exports = {
  preset: 'react-native',
  // The navigators are published as ES modules: a test of the real ones needs them translated.
  transformIgnorePatterns: ['node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|react-native-[a-z-]+)/)'],
};
