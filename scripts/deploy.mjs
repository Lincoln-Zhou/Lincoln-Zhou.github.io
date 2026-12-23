// Build from a clean source branch and publish only generated files to the existing Pages branch.
import {execFileSync} from 'node:child_process'
import {cpSync,mkdtempSync,readFileSync,rmSync,readdirSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
const git=(args,cwd=process.cwd())=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim()
const npm=cmd=>execFileSync(process.execPath,[process.env.npm_execpath,'run',cmd],{stdio:'inherit'})
if(git(['branch','--show-current'])!=='astro'||git(['status','--porcelain']))throw new Error('Commit all source changes on astro before publishing.')
if(!/[:/]Lincoln-Zhou\/Lincoln-Zhou\.github\.io(?:\.git)?$/i.test(git(['remote','get-url','origin'])))throw new Error('Unexpected destination repository')
npm('test')
npm('build')
// Every image served locally should be reproducible after cloning astro.
if(existsSync('dist/photographs')){
  const tracked=new Set(git(['ls-files','-z','public/photographs']).split('\0'))
  for(const file of readdirSync('dist/photographs',{recursive:true})){
    if(file.endsWith('.webp')&&!tracked.has('public/photographs/'+file.replaceAll('\\','/'))){
      throw new Error('Upload the album to R2 or commit its WebP files explicitly before publishing: '+file)
    }
  }
}
git(['fetch','origin','master'])
const previous=git(['rev-parse','FETCH_HEAD'])
if(!git(['show',previous+':README.md']).includes('/tree/astro'))throw new Error('The publishing branch changed. Inspect master before publishing.')
const temp=mkdtempSync(join(tmpdir(),'journal-pages-'))
const checkout=join(temp,'master')
git(['worktree','add','--detach',checkout,previous])
try{
  git(['rm','-q','-r','--','.'],checkout)
  cpSync('dist',checkout,{recursive:true})
  if(!readFileSync(join(checkout,'index.html'),'utf8').includes('Lincoln Zhou'))throw new Error('Unexpected homepage')
  git(['add','-f','--','.'],checkout)
  git(['push','origin','HEAD:refs/heads/astro'])
  if(git(['status','--porcelain'],checkout)){
    git(['commit','-m','Publish Astro site from '+git(['rev-parse','--short','HEAD'])],checkout)
    git(['push','origin','HEAD:refs/heads/master'],checkout)
  }
}finally{
  git(['worktree','remove','--force',checkout])
  rmSync(temp,{recursive:true,force:true})
}
