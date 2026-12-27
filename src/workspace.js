// DSH 0.3 takes a path string. 0.4 validates a WorkspaceLocation instead.
// Only retry a rejected argument shape, never a denied or failed file read.
const locations=new WeakSet()
export async function workspaceRequest(ctx,method,id,path,...args){
  const files=ctx.get('remote').workspaceFiles
  if(!locations.has(ctx)){
    const result=await files[method](id,path,...args)
    const error=result?.error
    if(error?.code!=='gateway/input-invalid'||error.details?.field!=='location'||
        error.details.endpoint!=='workspaceFiles/'+method||args.at(-1)?.aborted)return result
    locations.add(ctx)
  }
  return files[method](id,{path},...args)
}
