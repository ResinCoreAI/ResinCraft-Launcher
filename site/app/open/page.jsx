import OpenLauncher from '@/components/OpenLauncher'

// The "ResinCraft Launcher" button on a player's Discord status leads here (Discord buttons only take web
// addresses): it opens the launcher when it's installed, and the download when it isn't.
export const metadata = {
  title: 'Open ResinCraft',
  robots: { index: false },
  alternates: { canonical: '/open/' },
}

export default function OpenPage() {
  return <OpenLauncher />
}
