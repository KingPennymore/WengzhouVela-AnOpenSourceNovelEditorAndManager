/** Chapter summaries live in the work `.vela`; keys follow a heading and its duplicate order. */
export const MAX_CHAPTER_SUMMARY=500;

export function normalizeChapterTitle(value){
  return String(value??'').trim().replace(/\s+/g,' ').toLowerCase();
}

export function chapterKey(title,occurrence=0){
  return `${normalizeChapterTitle(title)}\u0000${occurrence}`;
}

/** One key per outline section; preamble has no chapter summary. */
export function chapterKeys(index){
  const counts=new Map();
  return (index?.sections||[]).map(section=>{
    if(!section||section.kind==='preamble')return null;
    const base=normalizeChapterTitle(section.title),
      occurrence=counts.get(base)||0;
    counts.set(base,occurrence+1);
    return chapterKey(base,occurrence);
  });
}

export function sanitizeChapterSummary(value){
  return String(value??'').replace(/\r\n?/g,'\n').trim().slice(0,MAX_CHAPTER_SUMMARY);
}

export function summaryMap(value){
  return value&&typeof value==='object'&&!Array.isArray(value)?value:{};
}

export function summaryText(entry){
  return entry&&typeof entry.summary==='string'?entry.summary:'';
}
