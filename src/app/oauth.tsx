// Return address of the providers' sign-in (r13-s3a A4; S3-E2): `<origin>/oauth`. The route only completes the sign-in and
// hands the connection to syncStore.connect resp. renew (S3-E11) – OAuthReturn holds the runs meanwhile and goes back without
// a reload; natively (Android deep link) it closes without effect.

import { OAuthReturn } from '@/ui/settings/OAuthReturn';

export default function OAuthScreen() {
  return <OAuthReturn />;
}
