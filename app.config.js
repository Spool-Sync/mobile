// Build variants on top of app.json.
//
// APP_VARIANT=development (set by the "development" EAS profile) produces a
// separate "SpoolSync Dev" app with a ".dev" bundle id / package, so the dev
// client installs side by side with the preview/production app.
const IS_DEV = process.env.APP_VARIANT === 'development';

module.exports = ({ config }) => {
  if (!IS_DEV) return config;
  return {
    ...config,
    name: `${config.name} Dev`,
    scheme: `${config.scheme}-dev`,
    ios: {
      ...config.ios,
      bundleIdentifier: `${config.ios.bundleIdentifier}.dev`,
    },
    android: {
      ...config.android,
      package: `${config.android.package}.dev`,
    },
  };
};
