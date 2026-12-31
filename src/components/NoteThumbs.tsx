import Image from 'next/image';
import smartImageLoader from '../lib/imageLoader';
import type { NoteScene } from '../lib/noteScenes';

/** Las notas de un perfume, cada una con la foto de su ingrediente. */
export default function NoteThumbs({ scenes }: { scenes: NoteScene[] }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-3">
      {scenes.map(({ label, image }) => (
        <li key={label} className="flex items-center gap-2.5 text-sm text-aura-ink">
          {image && <Image src={image} alt="" width={44} height={44} loader={smartImageLoader} className="size-11 rounded-full object-cover object-[50%_78%]" />}
          {label}
        </li>
      ))}
    </ul>
  );
}
