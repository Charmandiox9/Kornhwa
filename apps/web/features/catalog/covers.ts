export function media(id: string) {
  return "/media/pages/" + id;
}

export function workCover(w: {
  coverUrl?: string | null;
  cover?: string | null;
}) {
  return w.coverUrl || (w.cover ? media(w.cover) : "");
}
