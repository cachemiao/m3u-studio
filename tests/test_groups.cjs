const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("../app/static/group-core.js");
const seed = () => ({lists:[
 {id:"a",groups:["News","Empty"],channels:[{id:"one",name:"Channel",group:"News",epg_id:"id",url:"https://example.invalid/a"}]},
 {id:"b",groups:["News"],channels:[{id:"one",name:"Existing",group:"News"}]}
]});
const edit = (mode, extra={}) => core.edit(seed(), {mode,listId:"a",group:"News",...extra}, ()=>"one");
test("group rename and duplicate preserve metadata and original state",()=>{
 const rename=edit("rename",{name:"Updated"});
 assert.equal(rename.lists[0].channels[0].group,"Updated");
 const duplicate=edit("duplicate",{name:"Copy"});
 assert.equal(duplicate.lists[0].channels.length,2);
 assert.equal(duplicate.lists[0].channels[1].epg_id,"id");
 assert.notEqual(duplicate.lists[0].channels[0].id,duplicate.lists[0].channels[1].id);
 assert.throws(()=>edit("duplicate",{name:"News"}));
});
test("cross-list group copy merges, move removes source, delete is empty-only",()=>{
 const copied=edit("copy",{targetId:"b"});
 assert.equal(copied.lists[0].channels.length,1);
 assert.equal(copied.lists[1].channels.length,2);
 assert.equal(copied.lists[1].groups.length,1);
 assert.notEqual(copied.lists[1].channels[0].id,copied.lists[1].channels[1].id);
 const moved=edit("move",{targetId:"b"});
 assert.deepEqual(moved.lists[0].groups,["Empty"]);
 assert.equal(moved.lists[0].channels.length,0);
 assert.throws(()=>edit("delete"));
 assert.deepEqual(core.edit(seed(),{mode:"delete",listId:"a",group:"Empty"},()=>"new").lists[0].groups,["News"]);
});
