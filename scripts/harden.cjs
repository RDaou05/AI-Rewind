const { flipFuses, FuseVersion, FuseV1Options: F } = require("@electron/fuses");
flipFuses(process.argv[2], {
  version: FuseVersion.V1,
  [F.RunAsNode]: false,
  [F.EnableNodeOptionsEnvironmentVariable]: false,
  [F.EnableNodeCliInspectArguments]: false,
  [F.EnableEmbeddedAsarIntegrityValidation]: true,
  [F.OnlyLoadAppFromAsar]: true,
}).catch((e) => {
  console.error(e);
  process.exit(1);
});
