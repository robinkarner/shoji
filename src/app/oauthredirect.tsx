// Google's own return address in the app (r13-s3b S3-E5; R13-S3B-B1): Android comes back with `<package>:/oauthredirect`, iOS
// with `<reversed client id>:/oauthredirect`. The sign-in sheet takes the return itself; when Android also hands the deep link to
// the app, this route closes without effect like /oauth (OAuthReturn natively) instead of showing „Diese Seite gibt es nicht.“.
// The web has no such return (Google's token model comes back on /oauth) – there the address is unknown like any other.

import { Platform } from 'react-native';

import { OAuthReturn } from '@/ui/settings/OAuthReturn';

import NotFoundScreen from './+not-found';

export default function OAuthRedirectScreen() {
  return Platform.OS === 'web' ? <NotFoundScreen /> : <OAuthReturn />;
}
