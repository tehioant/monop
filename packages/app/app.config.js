export default ({ config }) => {
  const appleTeamId = process.env.APPLE_TEAM_ID;
  if (!appleTeamId) return config;

  return {
    ...config,
    ios: { ...config.ios, appleTeamId },
  };
};
