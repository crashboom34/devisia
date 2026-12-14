import { redirect } from 'next/navigation';

// L'ancien chemin ne doit plus contourner les contrôles du catalogue.
export default function ModelCatalogCompatibility() {
  redirect('/admin/ai#modeles');
}
