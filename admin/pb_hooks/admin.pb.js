// Private management commands. No unauthenticated HTTP import/export routes.
$app.rootCmd.addCommand(new Command({
  use: 'init-admin',
  run: () => {
    const app = $app
    if (app.countRecords('_superusers')) return
    const login = JSON.parse(toString($os.readFile(app.dataDir() + '/../first-login.txt')))
    const admin = new Record(app.findCollectionByNameOrId('_superusers'))
    admin.set('email', login.email)
    admin.setPassword(login.password)
    app.save(admin)
  }
}))

$app.rootCmd.addCommand(new Command({
  use: 'sync-markets',
  run: () => {
    const rows = JSON.parse(toString($os.readFile($app.dataDir() + '/../snapshot.json')))
    if (!rows.length) throw new Error('缺少有效快照')
    $app.runInTransaction(tx => {
      const collection = tx.findCollectionByNameOrId('area_prices')
      const existing = {}
      for (const old of tx.findAllRecords('area_prices')) existing[old.getString('snapshot_id')] = old
      for (const row of rows) {
        const record = existing[row.snapshot_id] || new Record(collection)
        if (record.isNew()) record.set('status','原始')
        for (const key of Object.keys(row)) record.set(key, row[key])
        record.set('current', true)
        tx.save(record)
        delete existing[row.snapshot_id]
      }
      for (const key of Object.keys(existing)) {
        const old = existing[key]
        // Retire reviewed history. Unedited placeholders need no history.
        if (old.getString('status')==='原始' && !old.getString('publication')) {
          tx.delete(old)
          continue
        }
        if (!old.getBool('current')) continue
        old.set('current',false)
        tx.save(old)
      }
    })
    console.log('同步 ' + rows.length + ' 个市场记录')
  }
}))

$app.rootCmd.addCommand(new Command({
  use: 'export-markets',
  run: () => {
    const rows = []
    for (const r of $app.findRecordsByFilter('area_prices','current = true && publication != ""','snapshot_id',0,0)) {
      rows.push(JSON.parse(r.getString('publication')))
    }
    $os.writeFile($app.dataDir() + '/../publication.json',JSON.stringify(rows),384)
  }
}))

onRecordCreateRequest(() => {throw new ForbiddenError('只能通过命令同步基准数据')},'area_prices','audit_log')
onRecordDeleteRequest(() => {throw new ForbiddenError('请保留审计记录，使用已撤回状态下架价格')},'area_prices','audit_log')
onRecordUpdateRequest(() => {throw new ForbiddenError('审计日志为只读')},'audit_log')
onRecordUpdateRequest(e => {
  if (!e.hasSuperuserAuth()) throw new ForbiddenError()
  const r = e.record
  const old = r.original()
  const before = old.getString('status')
  const after = r.getString('status')
  if (!old.getBool('current')) throw new BadRequestError('历史月份仅供查阅')
  for (const key of ['id','region','city','district','month','region_code','snapshot_id','sale_ref','rent_ref','publication','current']) {
    if (old.getString(key) !== r.getString(key)) throw new BadRequestError('字段只读 '+key)
  }
  const transitions = {
    '原始':['草稿','待审核'],
    '草稿':['草稿','待审核'],
    '待审核':['已通过','已退回'],
    '已退回':['草稿','待审核'],
    '已通过':['草稿','待审核','已撤回'],
    '已撤回':['草稿','待审核']
  }
  if (!(transitions[before]||[]).includes(after)) throw new BadRequestError('请按草稿、待审核、已通过顺序操作')
  const details = v => ({
    sale:v.getFloat('sale')||null, rent:v.getFloat('rent')||null,
    source:v.getString('source'),url:v.getString('url')
  })
  const delta = details(r)
  if (before==='待审核' && JSON.stringify(delta)!==JSON.stringify(details(old))) {
    throw new BadRequestError('待审核时不可修改报价和依据。请退回后重新提交')
  }
  if (after==='待审核' || after==='已通过') {
    if (!(delta.sale>0 || delta.rent>0)) throw new BadRequestError('请至少填写一项正数单价')
    if (delta.sale && !Number.isInteger(delta.sale)) throw new BadRequestError('售价应为整数元/㎡')
    if (delta.rent && Math.abs(Math.round(delta.rent*100)-delta.rent*100)>0.0001) throw new BadRequestError('租金最多两位小数')
    if (delta.source.trim().length<2 || /[<>\r\n]/.test(delta.source)) throw new BadRequestError('请填写公开来源名称')
    if (!/^https:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/[^<>\s]*)?$/.test(delta.url) ||
        /[?&](token|secret|key|password|auth)=/i.test(delta.url)) throw new BadRequestError('请提供公开 HTTPS 来源链接，请勿包含令牌')
  }
  if ((after==='已退回'||after==='已撤回') && !r.getString('note').trim()) throw new BadRequestError('请填写处理理由')
  if (after==='已通过') r.set('publication', JSON.stringify(Object.assign({
    region:r.getString('region_code'),city:r.getString('city'),district:r.getString('district'),month:r.getString('month')
  }, delta)))
  if (after==='已撤回') r.set('publication','')
  const snapshot = v => Object.assign(details(v),{
    status:v.getString('status'),note:v.getString('note'),publication:v.getString('publication'),
    sale_ref:v.getFloat('sale_ref'),rent_ref:v.getFloat('rent_ref')
  })
  e.app.runInTransaction(tx => {
    const latest=tx.findRecordById('area_prices',r.id)
    if (latest.getString('updated')!==old.getString('updated')) throw new BadRequestError('价格已更改，请刷新后重试')
    e.app=tx
    const log=new Record(tx.findCollectionByNameOrId('audit_log'))
    for (const key of ['region','city','district','month','snapshot_id']) log.set(key,r.getString(key))
    log.set('action',after)
    log.set('actor',e.auth.id)
    log.set('previous',snapshot(old))
    log.set('result',snapshot(r))
    tx.save(log)
    e.next()
  })
},'area_prices')
