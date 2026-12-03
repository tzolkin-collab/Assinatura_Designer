'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// O app abre direto no último projeto em que a pessoa trabalhou. A lista de projetos só aparece
// para quem ainda não abriu nenhum neste navegador; depois disso, trocar é pelo seletor do menu.
// Se o projeto guardado não existir mais ou a pessoa tiver perdido o acesso, a própria tela do
// projeto devolve para a lista (useBrandPermissions).
export default function Home() {
  const router = useRouter();
  useEffect(() => {
    const ultimo = localStorage.getItem('sidebar_last_brand');
    router.replace(ultimo ? `/${ultimo}` : '/galeria');
  }, [router]);
  return null;
}
