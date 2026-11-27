/**
 * Self-hosted fonts (bundled by Vite) – the admin panel never loads fonts from third-party CDNs.
 * The caption fonts match the ones used by the mobile preview and the FFmpeg renderer.
 */
import inter400 from '@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf?url';
import inter500 from '@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf?url';
import inter600 from '@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf?url';
import inter700 from '@expo-google-fonts/inter/700Bold/Inter_700Bold.ttf?url';
import inter800 from '@expo-google-fonts/inter/800ExtraBold/Inter_800ExtraBold.ttf?url';
import mont500 from '@expo-google-fonts/montserrat/500Medium/Montserrat_500Medium.ttf?url';
import mont700 from '@expo-google-fonts/montserrat/700Bold/Montserrat_700Bold.ttf?url';
import mont800 from '@expo-google-fonts/montserrat/800ExtraBold/Montserrat_800ExtraBold.ttf?url';
import mont900 from '@expo-google-fonts/montserrat/900Black/Montserrat_900Black.ttf?url';
import oswald500 from '@expo-google-fonts/oswald/500Medium/Oswald_500Medium.ttf?url';
import oswald700 from '@expo-google-fonts/oswald/700Bold/Oswald_700Bold.ttf?url';
import playfair500 from '@expo-google-fonts/playfair-display/500Medium/PlayfairDisplay_500Medium.ttf?url';
import playfair700 from '@expo-google-fonts/playfair-display/700Bold/PlayfairDisplay_700Bold.ttf?url';
import rubik500 from '@expo-google-fonts/rubik/500Medium/Rubik_500Medium.ttf?url';
import rubik700 from '@expo-google-fonts/rubik/700Bold/Rubik_700Bold.ttf?url';

const FACES: [string, string, string][] = [
  ['Inter', inter400, '400'],
  ['Inter', inter500, '500'],
  ['Inter', inter600, '600'],
  ['Inter', inter700, '700'],
  ['Inter', inter800, '800'],
  ['Montserrat', mont500, '500'],
  ['Montserrat', mont700, '700'],
  ['Montserrat', mont800, '800'],
  ['Montserrat', mont900, '900'],
  ['Oswald', oswald500, '500'],
  ['Oswald', oswald700, '700'],
  ['Playfair Display', playfair500, '500'],
  ['Playfair Display', playfair700, '700'],
  ['Rubik', rubik500, '500'],
  ['Rubik', rubik700, '700'],
];

export function loadFonts(): void {
  for (const [family, url, weight] of FACES) {
    const face = new FontFace(family, `url(${url})`, { weight, display: 'swap' });
    document.fonts.add(face);
    face.load().catch(() => undefined);
  }
}
