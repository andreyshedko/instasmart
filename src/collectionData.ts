export type Collection={name:string; ids:string[]}
export function readCollections():Collection[] {
  try {
    const data:unknown=JSON.parse(localStorage.getItem('collections')||'[]')
    if(!Array.isArray(data))return []
    return data.flatMap(item=>typeof item==='string'?[{name:item,ids:[]}]:
      typeof item?.name==='string'&&Array.isArray(item.ids)?[{name:item.name,ids:item.ids.filter((id:unknown)=>typeof id==='string')}]:[])
  } catch {return []}
}

