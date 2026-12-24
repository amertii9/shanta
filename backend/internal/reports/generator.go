package reports

import (
	"bytes"
	"fmt"

	"github.com/go-pdf/fpdf"
	"github.com/xuri/excelize/v2"
)

// SummaryItem represents a key-value footer or KPI line in a report.
type SummaryItem struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

// ReportTable provides a uniform structure for JSON preview, PDF export, and Excel export.
type ReportTable struct {
	Key      string        `json:"key"`
	Title    string        `json:"title"`
	Subtitle string        `json:"subtitle"`
	Headers  []string      `json:"headers"`
	Rows     [][]string    `json:"rows"`
	Summary  []SummaryItem `json:"summary"`
}

// RenderPDF builds a clean landscape A4 PDF report branded for Shanta.
func RenderPDF(rep ReportTable) ([]byte, error) {
	pdf := fpdf.New("L", "mm", "A4", "")
	pdf.SetMargins(12, 14, 12)
	pdf.AddPage()

	// Brand Header
	pdf.SetFillColor(15, 76, 58) // #0F4C3A dark green
	pdf.SetTextColor(255, 255, 255)
	pdf.SetFont("Arial", "B", 14)
	pdf.CellFormat(0, 11, "SHANTA - "+rep.Title, "", 1, "L", true, 0, "")

	pdf.SetTextColor(90, 95, 100)
	pdf.SetFont("Arial", "", 9)
	pdf.Ln(2)
	pdf.CellFormat(0, 6, rep.Subtitle, "", 1, "L", false, 0, "")
	pdf.Ln(3)

	// Calculate column widths evenly across 273mm usable width
	colCount := len(rep.Headers)
	if colCount == 0 {
		colCount = 1
	}
	colW := 273.0 / float64(colCount)

	// Table Header
	pdf.SetFillColor(232, 243, 239)
	pdf.SetTextColor(15, 76, 58)
	pdf.SetFont("Arial", "B", 8)
	for _, h := range rep.Headers {
		pdf.CellFormat(colW, 7, truncate(h, 24), "1", 0, "L", true, 0, "")
	}
	pdf.Ln(-1)

	// Rows
	pdf.SetTextColor(30, 41, 59)
	pdf.SetFont("Arial", "", 8)
	for i, row := range rep.Rows {
		fill := i%2 == 1
		if fill {
			pdf.SetFillColor(248, 250, 249)
		}
		for c := 0; c < colCount; c++ {
			val := ""
			if c < len(row) {
				val = row[c]
			}
			pdf.CellFormat(colW, 6.5, truncate(val, 28), "1", 0, "L", fill, 0, "")
		}
		pdf.Ln(-1)
	}

	if len(rep.Rows) == 0 {
		pdf.CellFormat(273, 8, "No records matching selected filters.", "1", 1, "C", false, 0, "")
	}

	// Summary Footer
	if len(rep.Summary) > 0 {
		pdf.Ln(4)
		pdf.SetFont("Arial", "B", 9)
		pdf.SetTextColor(15, 76, 58)
		pdf.CellFormat(0, 6, "Summary", "", 1, "L", false, 0, "")
		pdf.SetFont("Arial", "", 9)
		pdf.SetTextColor(30, 41, 59)
		for _, s := range rep.Summary {
			pdf.CellFormat(95, 6, s.Label+":", "", 0, "L", false, 0, "")
			pdf.CellFormat(80, 6, s.Value, "", 1, "L", false, 0, "")
		}
	}

	var buf bytes.Buffer
	if err := pdf.Output(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// RenderExcel builds an .xlsx workbook for the given ReportTable.
func RenderExcel(rep ReportTable) ([]byte, error) {
	f := excelize.NewFile()
	defer func() { _ = f.Close() }()

	sheet := "Report"
	idx, err := f.NewSheet(sheet)
	if err != nil {
		return nil, err
	}
	f.SetActiveSheet(idx)
	_ = f.DeleteSheet("Sheet1")

	_ = f.SetCellValue(sheet, "A1", "Shanta - "+rep.Title)
	_ = f.SetCellValue(sheet, "A2", rep.Subtitle)

	headerStyle, _ := f.NewStyle(&excelize.Style{
		Font: &excelize.Font{Bold: true, Color: "FFFFFF"},
		Fill: excelize.Fill{Type: "pattern", Color: []string{"0F4C3A"}, Pattern: 1},
	})

	for c, h := range rep.Headers {
		cell, _ := excelize.CoordinatesToCellName(c+1, 4)
		_ = f.SetCellValue(sheet, cell, h)
		_ = f.SetCellStyle(sheet, cell, cell, headerStyle)
	}

	for rIdx, row := range rep.Rows {
		for cIdx, val := range row {
			cell, _ := excelize.CoordinatesToCellName(cIdx+1, 5+rIdx)
			_ = f.SetCellValue(sheet, cell, val)
		}
	}

	sumRow := 6 + len(rep.Rows)
	for i, s := range rep.Summary {
		c1, _ := excelize.CoordinatesToCellName(1, sumRow+i)
		c2, _ := excelize.CoordinatesToCellName(2, sumRow+i)
		_ = f.SetCellValue(sheet, c1, s.Label)
		_ = f.SetCellValue(sheet, c2, s.Value)
	}

	for c := range rep.Headers {
		colName, _ := excelize.ColumnNumberToName(c + 1)
		_ = f.SetColWidth(sheet, colName, colName, 20)
	}

	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	if max <= 3 {
		return s[:max]
	}
	return fmt.Sprintf("%s...", s[:max-3])
}
