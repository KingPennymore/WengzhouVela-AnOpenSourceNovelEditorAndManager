// Every whitespace-separated keyword must match somewhere in the same entry.
export function glossaryKeywords(query){return [...new Set(String(query||'').trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean))];}

const searchText=new WeakMap();
const noAliases=[];

export function matchesGlossary(entry,keywords){
  if(!keywords.length)return true;
  const {term,category,definition}=entry,aliases=entry.aliases||noAliases;
  let cached=searchText.get(entry);
  // Entries can be edited in place in the .gly page before their next autosave.
  if(!cached||cached.term!==term||cached.category!==category||cached.definition!==definition||
    cached.aliases.length!==aliases.length||cached.aliases.some((alias,index)=>alias!==aliases[index])){
    cached={term,category,definition,aliases:[...aliases],
      text:[term,category,definition,...aliases].filter(Boolean).join(' ').toLocaleLowerCase()};
    searchText.set(entry,cached);
  }
  return keywords.every(keyword=>cached.text.includes(keyword));
}
