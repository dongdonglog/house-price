// All collection API rules are null (superuser only).
migrate((app) => {
  const users = app.findCollectionByNameOrId("users")
  users.createRule = null
  app.save(users)
  const text = (name, max = 100) => ({ name, type: 'text', max })
  const stamp = name => ({ name, type: 'autodate', onCreate: true, onUpdate: name === 'updated' })
  const price = (name, max) => ({ name, type: 'number', min: 0, max })
  const scope = () => [text('region'), text('city'), text('district'), text('month', 7)]
  app.save(new Collection({
    type: 'base', name: 'area_prices',
    fields: [
      ...scope(),
      price('sale_ref', 1000000), price('rent_ref', 5000),
      { type:'select', name:'status', required:true, maxSelect:1,
        values:['原始','草稿','待审核','已通过','已退回','已撤回'] },
      price('sale', 1000000), price('rent', 5000),
      text('source', 120), { name:'url', type:'url' }, text('note', 500),
      text('region_code', 6), text('snapshot_id', 80), text('publication', 5000),
      { name:'current', type:'bool' }, stamp('updated')
    ],
    indexes:['CREATE UNIQUE INDEX idx_area_prices ON area_prices(snapshot_id)']
  }))
  app.save(new Collection({
    type:'base', name:'audit_log',
    fields:[...scope(),text('action'),text('actor'),stamp('created'),
      {name:'previous',type:'json'},{name:'result',type:'json'},text('snapshot_id',80)]
  }))
})
