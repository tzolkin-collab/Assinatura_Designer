import { redirect } from 'next/navigation';

// "Configurações gerais" era uma grade de quatro cartões que só levavam a outras páginas. As seções
// agora ficam na navegação lateral da própria tela; a raiz abre direto na primeira.
export default function GlobalSettingsPage() {
  redirect('/configuracoes/perfil');
}
