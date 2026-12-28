import { env } from 'node:process';

const team = env.APPLE_TEAM_ID;
if (!team || !/^[A-Z0-9]{10}$/.test(team))
  throw new Error('Expected a ten-character APPLE_TEAM_ID.');

// Keep signing separate from the build so the compiler and tests never receive the certificate.
export default {
  extends: './electron-builder.yml',
  forceCodeSigning: true,
  mac: {
    type: 'distribution',
    identity: `(${team})`,
    hardenedRuntime: true,
    entitlements: 'build/release.plist',
    entitlementsInherit: 'build/release.plist',
  },
  dmg: { sign: true },
};
