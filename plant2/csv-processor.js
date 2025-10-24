// plant2/csv-processor.js
// Plant 2 specific Excel processing for single usage.xls file
// Processes consolidated report with multiple work orders

const fs = require('fs').promises;
const path = require('path');
const XLSX = require('xlsx');

class Plant2ExcelProcessor {
    constructor() {
        this.skipCodes = ["0000", "BASE MIX", "FACE MIX", "COMPONENT"];  // Skip these specific codes
    }

    /**
     * Process the single usage.xls Excel file
     */
    async processExcelFile(filePath) {
        try {
            console.log(`Processing Plant 2 Excel file: ${filePath}`);
            
            // Read Excel file
            const workbook = XLSX.readFile(filePath);
            
            // Look for sheets in priority order: "results", "Data", then first sheet
            let sheetName;
            if (workbook.SheetNames.includes('results')) {
                sheetName = 'results';
            } else if (workbook.SheetNames.includes('Data')) {
                sheetName = 'Data';
            } else {
                sheetName = workbook.SheetNames[0];
            }
            const worksheet = workbook.Sheets[sheetName];
            
            // Convert to JSON array (array of arrays format)
            const jsonData = XLSX.utils.sheet_to_json(worksheet, { 
                header: 1,  // Return array of arrays instead of objects
                defval: ""  // Default value for empty cells
            });

            // ADD DEBUGGING BLOCK:
            console.log(`=== EXCEL DEBUG INFO ===`);
            console.log(`Sheet names: ${JSON.stringify(workbook.SheetNames)}`);
            console.log(`Using sheet: ${sheetName}`);
            console.log(`Raw jsonData length: ${jsonData.length}`);
            console.log(`First 5 raw rows:`, JSON.stringify(jsonData.slice(0, 5), null, 2));

            // Also try different parsing approach
            const alternativeData = XLSX.utils.sheet_to_json(worksheet, { 
                header: 'A',  // Use column letters as headers
                defval: ""
            });
            console.log(`Alternative parsing found ${alternativeData.length} rows`);
            if (alternativeData.length > 0) {
                console.log(`Alternative sample:`, JSON.stringify(alternativeData.slice(0, 2), null, 2));
            }
            console.log(`=== END DEBUG INFO ===`);
            
            const workOrders = this.parseExcelData(jsonData);
            
            if (workOrders.length === 0) {
                console.log(`ℹ️ No work orders found in ${filePath} (file may be empty)`);
                return null;
            }

            console.log(`Processed ${workOrders.length} work orders from Excel file`);
            
            return workOrders;

        } catch (error) {
            console.error(`Error processing Excel file ${filePath}:`, error.message);
            console.error(`Stack trace:`, error.stack);
            return null;
        }
    }

    /**
     * Parse Excel data into work orders array
     */
    parseExcelData(excelData) {
        if (excelData.length < 1) {
            throw new Error('Excel file has no data rows');
        }

        console.log(`Total Excel rows: ${excelData.length}`);
        console.log(`First 3 rows:`, excelData.slice(0, 3));

        // Filter for valid data rows - more flexible approach
        const dataRows = excelData.filter((row, index) => {
            // Skip completely empty rows
            if (!row || row.length === 0) return false;
            
            // Check if first column has a work order number (numeric or string that looks numeric)
            const workOrderCell = row[0];
            if (!workOrderCell) return false;
            
            // Convert to string and check if it looks like a work order number
            const workOrderStr = workOrderCell.toString().trim();
            if (!/^\d+$/.test(workOrderStr)) return false;
            
            // Must have at least 4 columns (work order, date, component, quantity)
            if (row.length < 4) return false;
            
            return true;
        });

        console.log(`Filtered data rows: ${dataRows.length}`);
        
        if (dataRows.length === 0) {
            console.log('Sample of all rows for debugging:');
            excelData.slice(0, 10).forEach((row, i) => {
                console.log(`Row ${i}:`, row);
            });
            throw new Error('No valid data rows found after filtering');
        }

        const workOrderMap = new Map();

        dataRows.forEach((row, index) => {
            try {
                const rawWorkOrderId = row[0]?.toString().trim();    // Column A - Work Order
                const moDateTime = row[1]?.toString().trim();        // Column B - Date  
                const component = row[2]?.toString().trim();         // Column C - Component
                const actualUse = parseFloat(row[3] || 0);          // Column D - Actual Usage
                
                // Transform work order ID: remove last character and add WO prefix
                // Example: "125979" becomes "WO12597"
                const workOrderId = rawWorkOrderId ? 'WO' + rawWorkOrderId.slice(0, -1) : '';
                
                console.log(`DEBUG: Raw=${rawWorkOrderId} → Transformed=${workOrderId}, Component='${component}', Qty=${actualUse}`);
                
                // Fix known typos in component codes
                const fixedComponent = component === "9900006" ? "99000006" : 
                                    component === "0000" ? "0" : component;
                
                // Skip if this is a component we don't want to process
                if (this.skipCodes.includes(fixedComponent)) {
                    console.log(`Skipping excluded component: ${fixedComponent} in WO ${workOrderId}`);
                    return;
                }

                if (workOrderId && fixedComponent && actualUse > 0) {
                    // Get or create work order entry
                    if (!workOrderMap.has(workOrderId)) {
                        workOrderMap.set(workOrderId, {
                            workOrderId: workOrderId,
                            moDateTime: moDateTime,
                            materials: new Map(),
                            processedAt: new Date().toISOString()
                        });
                    }

                    const workOrder = workOrderMap.get(workOrderId);
                    
                    // For Plant 2, we use ACTUAL_USE directly (already in pounds)
                    // If multiple entries for same component, keep the latest (last in file)
                    workOrder.materials.set(fixedComponent, {
                        component: fixedComponent,
                        quantity: actualUse
                    });
                    
                    console.log(`Found ${fixedComponent} in WO ${workOrderId} - Quantity: ${actualUse} lbs`);
                }
            } catch (error) {
                console.warn(`Error parsing row ${index + 1}: ${JSON.stringify(row)}`);
            }
        });

        // Convert to array and flatten materials map
        const workOrders = Array.from(workOrderMap.values()).map(workOrder => ({
            workOrderId: workOrder.workOrderId,
            moDateTime: workOrder.moDateTime,
            materials: Array.from(workOrder.materials.values()),
            processedAt: workOrder.processedAt
        }));

        // Log processing summary
        workOrders.forEach(workOrder => {
            console.log(`Work Order ${workOrder.workOrderId}: ${workOrder.materials.length} materials`);
            workOrder.materials.forEach(material => {
                console.log(`  Component ${material.component} → ${material.quantity} lbs`);
            });
        });

        return workOrders;
    }

    /**
     * Get basic stats
     */
    getStats() {
        return {
            mode: 'scheduled',
            plant: 'plant2',
            skipCodes: this.skipCodes
        };
    }
}

module.exports = Plant2ExcelProcessor;