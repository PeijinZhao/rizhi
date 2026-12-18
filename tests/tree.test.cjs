const {test}=require('node:test'), assert=require('node:assert/strict');
const src=require('node:fs').readFileSync(require.resolve('../rizhi/web/91_tree.js'),'utf8');
const tree=Function(src+'\nreturn SpaceTree;')();
const chain=n=>Array.from({length:n},(_,i)=>({id:'n'+i,parent:i?'n'+(i-1):null}));
test('root, self, cycle and foreign nodes are rejected',()=>{
  const a=chain(4);
  for(const [i,j] of [[0,2],[1,1],[1,3]])assert(tree.moveError(a,a[i],a[j]));
  assert(tree.moveError(a,a[2],{...a[0]}));
  assert.equal(tree.moveError(a,a[3],a[0]),null);
});
test('depth 500 is legal, 501 is not, even for collapsed children',()=>{
  const a=chain(500),branch={id:'b',parent:'n0',fold:true};
  a.push(branch,{id:'c',parent:'b'});
  assert.equal(tree.moveError(a,branch,a[498]),null);
  assert.equal(tree.moveError(a,branch,a[499]),'分支过深');
});
test('collapsed layout preserves ordering, uncollapsed export and board coordinates',()=>{
  const a=chain(4);a[1].fold=true;a[1].xy=[30,50];a[3].parent='n0';
  const copy=structuredClone(a);
  assert.deepEqual(tree.layout(a).map(p=>[p.n.id,p.y]),[['n0',51],['n1',0],['n3',102]]);
  assert.equal(tree.layout(a,true).length,4);assert.deepEqual(a,copy);
});
