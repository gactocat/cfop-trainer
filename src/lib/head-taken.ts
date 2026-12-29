// Whether React has taken over the head tags the page's HTML came with (its
// title, description, Safari's banner...). Next.js has them in a Suspense
// boundary, which React hydrates after the page itself, behind all else. A
// move before that drops the boundary as it is, and its tags stay in <head>
// for good beside the new page's: two titles, and the banner's tag on a timer.
// HeadTaken stands in a boundary of its own after it, hydrated in the same
// pass, and tells when it was.
let told = () => {};
const taken = new Promise<void>((resolve) => { told = resolve; });

export const headTaken = () => taken;
export const noteHeadTaken = () => told();
