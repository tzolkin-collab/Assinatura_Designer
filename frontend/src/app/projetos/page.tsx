import { redirect } from 'next/navigation';

// "Projetos da equipe" repetia o filtro "Outros projetos" da lista de projetos: mesma lista
// (/brands/discover, que só o administrador recebe) e o mesmo pedido de acesso. Quem tiver o
// endereço antigo salvo cai na lista, já nesse filtro se for administrador.
export default function ProjetosPage() {
  redirect('/galeria?modo=descobrir');
}
