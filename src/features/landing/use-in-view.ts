import { useEffect, useState, type RefObject } from "react";

/** Vrai tant que l'élément est à l'écran, avec une marge. Une scène invisible ne calcule rien. */
export function useInView(ref: RefObject<Element | null>, margin = "0px"): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { rootMargin: margin });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, margin]);
  return inView;
}

/** Vrai dès que l'élément s'est approché de l'écran une fois : c'est le moment de charger la 3D. */
export function useApproached(ref: RefObject<Element | null>, margin = "600px"): boolean {
  const inView = useInView(ref, margin);
  const [approached, setApproached] = useState(false);
  if (inView && !approached) setApproached(true);
  return approached;
}
