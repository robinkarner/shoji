// Fotos (r14-ph, ME20, ADR 0025; Robin N314 „Und dann fügst du noch jetzt einmal in der 1.1 eine Comes Later, wie wir es
// ursprünglich auch dann in Tagesplan hatten“): the sixth view of the bar, only a page that says it comes later – the day plan's
// PlaceholderPage with a sketch of pictures on a timeline. The address stays /fotos should the working name change; the scene is
// lazy (it mounts on the first visit, the start does not load it). Its menu „Ansicht“ is disabled; Rückgängig works app-wide.

import { crashProbe } from '@/dev/crashSwitch';
import { useRenderProbe } from '@/dev/renderProbe';
import { PhotosPage } from '@/ui/app/PhotosPage';
import { ViewShell } from '@/ui/app/ViewShell';
import { usePhoneLayout } from '@/ui/common/usePhoneLayout';

// a failure while drawing shows the error page inside the view's shell (r14-gf14, requirement 3)
export { ViewErrorBoundary as ErrorBoundary } from '@/ui/app/ErrorPage';

export default function PhotosScreen() {
  crashProbe('fotos');
  useRenderProbe('PhotosScreen');
  // the phone's form also across below 500 px high (r14-fo, E11)
  const compact = usePhoneLayout();
  return (
    <ViewShell compact={compact}>
      <PhotosPage compact={compact} />
    </ViewShell>
  );
}
