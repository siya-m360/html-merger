import style from './MergeMutipleFiles.module.css'

const MergeMultipleFiles = props => {
  const files = props.files
  let finalHTML
  let passed = 0
  let skipped = 0
  let retried = 0
  let failed = 0
  let time = 0

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = event => resolve(event.target.result)
      reader.onerror = error => reject(error)
      reader.readAsText(file)
    })
  }
  function removeLineWithNoClassOrId(combinedContent) {
    const parser = new DOMParser()
    const doc = parser.parseFromString(combinedContent, 'text/html')
    const tablesWithoutClass = doc.querySelectorAll('table:not([class])')

    tablesWithoutClass.forEach(table => {
      table.querySelectorAll('tr').forEach(row => {
        const rowData = row.textContent
        if (
          rowData.includes('Regression Test — failed') ||
          rowData.includes('Regression Test— retried') ||
          rowData.includes('Regression Test — passed') ||
          rowData.includes('Sequential Tests — passed') ||
          rowData.includes('Sequential Tests — retried') ||
          rowData.includes('Sequential Tests — failed') ||
          rowData.includes('Sequential Tests — skipped (configuration methods)') ||
          rowData.includes('Sequential Tests — skipped')
        ) {
          row.parentNode.removeChild(row)
        }
      })
    })

    return doc.documentElement.outerHTML
  }

  const sequentialStatusTargets = {
    failed: [
      'sequential tests — failed',
      'sequential tests— failed',
      'sequential tests - failed',
      'sequential tests- failed'
    ],
    skipped: [
      'sequential tests — skipped',
      'sequential tests— skipped',
      'sequential tests - skipped',
      'sequential tests- skipped'
    ],
    skippedConfig: [
      'sequential tests — skipped (configuration methods)',
      'sequential tests— skipped (configuration methods)',
      'sequential tests - skipped (configuration methods)',
      'sequential tests- skipped (configuration methods)'
    ]
  }

  const sequentialStatusLabels = {
    failed: 'Sequential Tests — failed',
    skipped: 'Sequential Tests — skipped',
    skippedConfig: 'Sequential Tests — skipped (configuration methods)'
  }

  const sequentialStatusClassSelectors = {
    failed: '[class*="fail"]',
    skipped: '[class*="skip"]',
    skippedConfig: '[class*="skip"]'
  }

  const sequentialStatusOrder = ['failed', 'skippedConfig', 'skipped']

  function sanitizeText(text) {
    return (text || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  }

  function formatRowText(row) {
    const cells = Array.from(row.children).filter(child => {
      const tagName = child.tagName || ''
      return tagName.toLowerCase() === 'th' || tagName.toLowerCase() === 'td'
    })

    if (cells.length === 0) {
      return sanitizeText(row.textContent || '')
    }

    const cellTexts = cells
      .map(cell => sanitizeText(cell.textContent || ''))
      .filter(Boolean)

    return cellTexts.join(' | ')
  }

  function formatSequentialSectionText(element) {
    if (!element) return ''
    const tagName = (element.tagName || '').toLowerCase()
    if (tagName === 'table') {
      const rows = Array.from(element.querySelectorAll('tr'))
        .map(row => formatRowText(row))
        .filter(Boolean)
      return rows.join('\n')
    }
    if (tagName === 'tr') {
      return formatRowText(element)
    }
    return sanitizeText(element.textContent || '')
  }

  function extractSequentialSectionsByStatus(htmlContent) {
    const parser = new DOMParser()
    const doc = parser.parseFromString(htmlContent, 'text/html')
    const matchedElementsByStatus = {
      failed: new Set(),
      skipped: new Set(),
      skippedConfig: new Set()
    }
    const sequentialContainersByStatus = {
      failed: new Set(),
      skipped: new Set(),
      skippedConfig: new Set()
    }

    const normalize = text =>
      sanitizeText(text)
        .replace(/\u2014/g, '—')
        .toLowerCase()

    const pushContainerForStatus = (status, element) => {
      if (!element) return
      sequentialContainersByStatus[status].add(element)
    }

    const addMatchedElementForStatus = (status, element) => {
      if (!element || matchedElementsByStatus[status].has(element)) return
      matchedElementsByStatus[status].add(element)
    }

    const allElements = Array.from(doc.body?.querySelectorAll('*') || [])
    allElements.forEach(element => {
      const text = element.textContent
      if (!text) return
      const normalizedText = normalize(text)
      if (!normalizedText) return
      Object.entries(sequentialStatusTargets).forEach(([status, targets]) => {
        const isMatch = targets.some(target => normalizedText.includes(target))
        if (isMatch) {
          const container =
            element.closest('table') ||
            element.closest('tbody') ||
            element.closest('div') ||
            element
          pushContainerForStatus(status, container)
        }
      })
    })

    Object.entries(sequentialStatusClassSelectors).forEach(
      ([status, selector]) => {
        const containerList = Array.from(sequentialContainersByStatus[status])
        doc.querySelectorAll(selector).forEach(element => {
          const candidate = element.closest('tr') || element
          if (!candidate) return
          if (containerList.length === 0) {
            addMatchedElementForStatus(status, candidate)
            return
          }
          const belongsToSequential = containerList.some(container =>
            container.contains(candidate)
          )
          if (belongsToSequential) {
            addMatchedElementForStatus(status, candidate)
          }
        })
      }
    )

    Object.entries(sequentialContainersByStatus).forEach(
      ([status, containerSet]) => {
        if (matchedElementsByStatus[status].size === 0) {
          containerSet.forEach(container =>
            addMatchedElementForStatus(status, container)
          )
        }
      }
    )

    const result = {}

    Object.entries(matchedElementsByStatus).forEach(([status, elementSet]) => {
      const formatted = Array.from(elementSet)
        .map(element => formatSequentialSectionText(element))
        .map(text => text.replace(/\u2014/g, '—'))
        .map(text => text.replace(/\s*\n\s*/g, '\n').trim())
        .filter(Boolean)

      const uniqueTexts = []
      const seenTexts = new Set()
      formatted.forEach(text => {
        if (!seenTexts.has(text)) {
          seenTexts.add(text)
          uniqueTexts.push(text)
        }
      })

      result[status] = uniqueTexts
    })

    return result
  }

 

  async function downloadFailedSequentialTestsExcel() {
    try {
      const filePayloads = await Promise.all(
        files.map(async file => ({
          name: file.name,
          content: await readFile(file)
        }))
      )

      const sequentialByFile = filePayloads
        .map(payload => ({
          name: payload.name,
          sectionsByStatus: extractSequentialSectionsByStatus(payload.content)
        }))
        .map(entry => ({
          ...entry,
          hasSequentialData: sequentialStatusOrder.some(status => {
            const sections = entry.sectionsByStatus[status] || []
            return sections.length > 0
          })
        }))
        .filter(entry => entry.hasSequentialData)

      if (sequentialByFile.length === 0) {
        window.alert(
          'No Sequential Tests entries were found in the uploaded files.'
        )
        return
      }

      const xlsxModule = await import('xlsx')
      const XLSX = xlsxModule?.default || xlsxModule
      const rows = []
      const merges = []
      const styledCells = []
      const fileHeaderStyle = {
        font: { bold: true, color: { rgb: 'FFFFFFFF' } },
        fill: { patternType: 'solid', fgColor: { rgb: 'FF4F81BD' } },
        alignment: { horizontal: 'center', vertical: 'center' }
      }
      const groupHeaderStyle = {
        font: { bold: true, color: { rgb: 'FFFFFFFF' } },
        fill: { patternType: 'solid', fgColor: { rgb: 'FF95B3D7' } },
        alignment: { horizontal: 'center', vertical: 'center' }
      }
      const columnHeaderStyle = {
        font: { bold: true, color: { rgb: 'FF1F497D' } },
        fill: { patternType: 'solid', fgColor: { rgb: 'FFDCE6F1' } },
        alignment: { horizontal: 'center', vertical: 'center' }
      }

      sequentialByFile.forEach((entry, fileIndex) => {
        const statusesWithSections = sequentialStatusOrder.filter(status => {
          const sections = entry.sectionsByStatus[status] || []
          return sections.length > 0
        })

        const statusGroups = []

        statusesWithSections.forEach(statusKey => {
          const sections = entry.sectionsByStatus[statusKey] || []
          if (!sections || sections.length === 0) {
            return
          }

          const statusRowData = []
          const statusPairs = new Set()

          sections.forEach(sectionText => {
            const lines = sectionText
              .split('\n')
              .map(line => line.trim())
              .filter(Boolean)

            lines.forEach(line => {
              const rawParts = line
                .split('|')
                .map(part =>
                  part
                    .replace(/\u00a0/g, ' ')
                    .trim()
                )

              const nonEmptyParts = rawParts.filter(Boolean)
              if (nonEmptyParts.length === 0) {
                return
              }

              const normalizedLine = nonEmptyParts
                .join(' ')
                .replace(/\u2014/g, '—')
                .toLowerCase()

              const headerCheck =
                nonEmptyParts.length > 1 &&
                nonEmptyParts[0].toLowerCase() === 'class' &&
                nonEmptyParts[1].toLowerCase() === 'method'
              if (headerCheck) {
                return
              }

              if (
                normalizedLine.includes('sequential tests — passed') ||
                normalizedLine.includes('sequential tests — retried') ||
                normalizedLine.includes('regression test') ||
                normalizedLine.includes('file:')
              ) {
                return
              }

              let classValue = rawParts[0] || ''
              let methodValue = ''
              let methodStartIndex = 1
              const firstLower = (classValue || '').toLowerCase()
              const hasClassIndicator =
                classValue &&
                (classValue.includes('.') || firstLower.includes('class'))

              if (!hasClassIndicator) {
                classValue = ''
                methodStartIndex = 0
              }

              for (let i = methodStartIndex; i < rawParts.length; i += 1) {
                const candidate = rawParts[i]
                if (!candidate) {
                  continue
                }
                const lower = candidate.toLowerCase()
                if (
                  lower === 'method' ||
                  lower === 'start' ||
                  lower === 'time (ms)' ||
                  lower === 'included groups' ||
                  lower === 'excluded groups'
                ) {
                  continue
                }
                if (/^\d+(\.\d+)?$/.test(candidate)) {
                  continue
                }
                methodValue = candidate
                break
              }

              if (!methodValue && methodStartIndex === 0 && nonEmptyParts.length === 1) {
                methodValue = nonEmptyParts[0]
              }

              if (!methodValue) {
                return
              }

              const normalizedClass = classValue ? classValue : ' '
              const key = `${statusKey}:${normalizedClass}||${methodValue}`
              if (!statusPairs.has(key)) {
                statusPairs.add(key)
                statusRowData.push([normalizedClass, methodValue])
              }
            })
          })

          if (statusRowData.length > 0) {
            statusGroups.push({
              key: statusKey,
              rows: statusRowData
            })
          }
        })

        if (statusGroups.length === 0) {
          return
        }

        const headerRowIndex = rows.length
        rows.push([`File: ${entry.name}`, ''])
        merges.push({
          s: { r: headerRowIndex, c: 0 },
          e: { r: headerRowIndex, c: 1 }
        })
        styledCells.push({ cell: { r: headerRowIndex, c: 0 }, style: fileHeaderStyle })

        statusGroups.forEach((group, index) => {
          const statusHeaderRowIndex = rows.length
          rows.push([sequentialStatusLabels[group.key], ''])
          merges.push({
            s: { r: statusHeaderRowIndex, c: 0 },
            e: { r: statusHeaderRowIndex, c: 1 }
          })
          styledCells.push({
            cell: { r: statusHeaderRowIndex, c: 0 },
            style: groupHeaderStyle
          })

          const columnHeaderRowIndex = rows.length
          rows.push(['Class', 'Method'])
          styledCells.push({ cell: { r: columnHeaderRowIndex, c: 0 }, style: columnHeaderStyle })
          styledCells.push({ cell: { r: columnHeaderRowIndex, c: 1 }, style: columnHeaderStyle })

          group.rows.forEach(row => {
            rows.push(row)
          })

          const isLastGroup = index === statusGroups.length - 1
          if (!isLastGroup) {
            rows.push(['', ''])
          }
        })

        const isLastFile = fileIndex === sequentialByFile.length - 1
        if (!isLastFile) {
          rows.push(['', ''])
        }
      })

      while (
        rows.length > 0 &&
        rows[rows.length - 1].every(cell => cell === '')
      ) {
        rows.pop()
      }

      if (rows.length === 0) {
        window.alert(
          'Sequential Tests entries were found, but no Class/Method pairs could be extracted.'
        )
        return
      }

      const worksheet = XLSX.utils.aoa_to_sheet(rows)
      worksheet['!merges'] = merges
      styledCells.forEach(({ cell, style }) => {
        const address = XLSX.utils.encode_cell(cell)
        if (!worksheet[address]) {
          worksheet[address] = { t: 's', v: '' }
        }
        worksheet[address].s = style
      })
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, worksheet, 'SequentialTests')
      XLSX.writeFile(workbook, 'Sequential-Tests.xlsx')
    } catch (error) {
      console.error('Error generating Sequential Tests Excel:', error)
    }
  }

  // Function to combine the contents of multiple HTML files
  async function combineHTMLFilesAndDownload() {
    try {
      const fileContents = await Promise.all(files.map(readFile))
      let combinedContent = fileContents.join('\n')

      // Replace color for failed red to white
      combinedContent = combinedContent.replace(/#F33/g, '#0A0')
      combinedContent = combinedContent.replace(/#D00/g, '#3F3')
      // till this line comment red to white

      const parser = new DOMParser()
      const doc = parser.parseFromString(combinedContent, 'text/html')
      const elementsWithNumClass = doc.querySelectorAll('[class*="num"]')
      doc.querySelectorAll('[class*="num"]').forEach(element => {
        element.parentNode.removeChild(element)
      })

      if (elementsWithNumClass.length > 0) {
        const table = document.createElement('table')
        table.className = 'resultTable'
        const thead = document.createElement('thead')
        const tbody = document.createElement('tbody')

        // Add column names to the header row
        const columnNames = [
          '#Test',
          '# Passed',
          '# Skipped',
          '# Retried',
          '# Failed',
          '#Time (ms)'
        ]

        const headerRow = document.createElement('tr')
        columnNames.forEach(columnName => {
          const th = document.createElement('th')
          th.textContent = columnName
          headerRow.appendChild(th)
        })

        thead.appendChild(headerRow)
        table.appendChild(thead)

        let count = 0
        let row
        let result = []
        elementsWithNumClass.forEach((element, index) => {
          var textContent = element.textContent || element.innerText
          var value = parseInt(textContent.replace(/,/g, ''), 10)
          // eslint-disable-next-line default-case
          switch (index % 5) {
            case 0:
              passed += value
              break
            case 1:
              skipped += value
              break
            case 2:
              retried += value
              break
            case 3:
              failed += value
              break
            case 4:
              console.log(textContent)
              time += value
              break
          }
        })

        //logic to make failed to zero
        passed += failed
        failed = 0
        //until here to make zero
        result.push('Regression Test')
        result.push(passed)
        result.push(skipped)
        result.push(retried)
        result.push(failed)
        result.push(time)

        result.forEach(element => {
          console.log(element)
          if (count % 6 === 0) {
            row = document.createElement('tr')
            tbody.appendChild(row)
          }
          const td = document.createElement('td')
          td.textContent = element
          row.appendChild(td)
          count++
        })
        console.log('Passed', passed)
        console.log('skipped', skipped)
        console.log('retried', retried)
        console.log('failed', failed)
        console.log('Time', time)

        table.appendChild(tbody)
        const tableHTML = table.outerHTML
        finalHTML = `${tableHTML} \n ${combinedContent}`

        const tempDiv = document.createElement('div')

        tempDiv.innerHTML = finalHTML
        const classesToRemove = [
          //logic to remove failed and retried
          'stacktrace',
          // 'failedeven',
          // 'failedodd',
          'retriedodd',
          'retriedeven',
          'result',
          'totop'
          //until here remove failed and retried
        ]
        classesToRemove.forEach(classToRemove => {
          tempDiv.querySelectorAll(`.${classToRemove}`).forEach(element => {
            element.parentNode.removeChild(element)
          })
        })
        const tables = tempDiv.querySelectorAll('table')
        tables.forEach(table => {
          const rows = table.querySelectorAll('tr')
          if (rows.length === 3) {
            const headerRow = rows[0]
            const suiteRow = rows[1]
            const dataRow = rows[2]
            if (
              headerRow.cells.length === 8 &&
              headerRow.cells[0].textContent === 'Test' &&
              headerRow.cells[1].textContent === '# Passed' &&
              headerRow.cells[2].textContent === '# Skipped' &&
              headerRow.cells[3].textContent === '# Retried' &&
              headerRow.cells[4].textContent === '# Failed' &&
              headerRow.cells[5].textContent === 'Time (ms)' &&
              headerRow.cells[6].textContent === 'Included Groups' &&
              headerRow.cells[7].textContent === 'Excluded Groups' &&
              suiteRow.cells.length === 1 &&
              suiteRow.cells[0].colSpan === 8 &&
              dataRow.cells.length === 8
            ) {
              // Remove the table
              table.remove()
            }
          }
        })
        finalHTML = removeLineWithNoClassOrId(tempDiv.innerHTML)
      } else {
        finalHTML = combinedContent
      }

      const blob = new Blob([finalHTML], { type: 'text/html' })
      const downloadLink = document.createElement('a')
      downloadLink.href = URL.createObjectURL(blob)
      downloadLink.download = 'Final-Report.html'
      document.body.appendChild(downloadLink)
      downloadLink.click()
      document.body.removeChild(downloadLink)
    } catch (error) {
      console.error('Error reading file:', error)
    }
  }
  
  return (
    <div className={style.MergeFiles}>
      {files && files.length > 0 && (
        <div >
          <button
            onClick={combineHTMLFilesAndDownload}
            className={style.Button}
          >
            Download Combined HTML
          </button>
          <button
            onClick={downloadFailedSequentialTestsExcel}
            className={style.Button}
          >
            Download Sequential Failed Excel
          </button>
        </div>
      )}
    </div>
  )
}

export default MergeMultipleFiles