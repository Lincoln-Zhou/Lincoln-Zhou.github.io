import {picture} from '../../scripts/markdown-photos.mjs'
const albums=import.meta.glob('../content/albums/*.json',{eager:true,import:'default'})

export function photo(id:string){
  const [name]=id.split('/')
  return picture(id, albums['../content/albums/'+name+'.json'])
}
