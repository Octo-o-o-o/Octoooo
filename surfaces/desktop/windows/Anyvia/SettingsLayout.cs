namespace Anyvia;

// The shared native settings surface. Product dialogs use this shell rather
// than the WinForms defaults; file pickers and system confirmations stay native.
internal static class SettingsLayout
{
    public static void Initialize(Form form, string title, Size size, Size minimum)
    {
        DesktopStyle.Apply(form);
        form.Text = "Anyvia · " + title; form.AccessibleName = title;
        form.ClientSize = size; form.MinimumSize = minimum;
        form.StartPosition = FormStartPosition.CenterParent;
        form.ShowInTaskbar = false; form.MinimizeBox = false;
        form.Shown += (_, _) => {
            var area = Screen.FromControl(form.Owner ?? form).WorkingArea;
            form.MinimumSize = new(Math.Min(form.MinimumSize.Width, area.Width), Math.Min(form.MinimumSize.Height, area.Height));
            var bounds = form.Bounds;
            int width = Math.Min(bounds.Width, area.Width), height = Math.Min(bounds.Height, area.Height);
            form.Bounds = new(Math.Clamp(bounds.Left, area.Left, area.Right - width), Math.Clamp(bounds.Top, area.Top, area.Bottom - height), width, height);
        };
    }

    public static TableLayoutPanel Stack(Padding padding = default) => new ContentStack { Padding = padding };

    public static Label Note(string text) => DesktopStyle.Label(text, DesktopStyle.CaptionSize, muted: true);
    public static Label Heading(string text) => DesktopStyle.Label(text, DesktopStyle.TitleSize, bold: true);
    public static Label FieldLabel(string text) => DesktopStyle.Label(text, DesktopStyle.CaptionSize, bold: true);

    public static TableLayoutPanel Header(string title, string note)
    {
        var header = Stack(new(24, 24, 24, 16));
        header.Controls.Add(Heading(title)); header.Controls.Add(Note(note));
        WrapLabels(header);
        return header;
    }

    public static QuietScrollPanel ScrollBody(out TableLayoutPanel body)
    {
        var viewport = new QuietScrollPanel { Dock = DockStyle.Fill, BackColor = DesktopStyle.Paper };
        var contents = Stack(new(24, 16, 24, 16)); body = contents;
        viewport.Content.Controls.Add(contents);
        viewport.ClientSizeChanged += (_, _) => contents.Width = Math.Max(1, viewport.ClientSize.Width);
        WrapLabels(contents);
        return viewport;
    }

    public static void WrapLabels(Control container)
    {
        bool fitting = false;
        void Fit()
        {
            if (fitting || container.ClientSize.Width < 40) return;
            fitting = true;
            try { foreach (var label in Descendants(container).OfType<Label>().Where(label => label.AutoSize)) {
                var parent = label.Parent!;
                int width = parent.ClientSize.Width - parent.Padding.Horizontal - label.Margin.Horizontal;
                if (width > 24) label.MaximumSize = new(width, 0);
            } } finally { fitting = false; }
        }
        container.Layout += (_, _) => Fit(); container.SizeChanged += (_, _) => Fit();
    }

    public static Control Input(Control input)
    {
        input.ForeColor = DesktopStyle.Ink; input.BackColor = DesktopStyle.Panel;
        input.Dock = DockStyle.None; input.Anchor = AnchorStyles.Top | AnchorStyles.Left;
        input.Margin = Padding.Empty;
        input.AccessibleName ??= input.Name;
        if (input is TextBox box) box.BorderStyle = BorderStyle.None;
        var frame = new InputFrame(input) { Dock = DockStyle.Fill, Height = 44, MinimumSize = new(0, 44), Margin = new(0, 0, 0, 16) };
        return frame;
    }

    public static void Field(TableLayoutPanel stack, string label, Control input)
    {
        input.AccessibleName = label;
        stack.Controls.Add(FieldLabel(label)); stack.Controls.Add(Input(input));
    }

    public static FlowLayoutPanel Actions(params Button[] buttons)
    {
        var row = new FlowLayoutPanel { Dock = DockStyle.Fill, AutoSize = true, AutoSizeMode = AutoSizeMode.GrowAndShrink, WrapContents = true, Margin = Padding.Empty, BackColor = DesktopStyle.Paper };
        row.Controls.AddRange(buttons); return row;
    }

    public static Button Cancel(Form form, string label = "取消")
    {
        var cancel = new BrandButton(label) { DialogResult = DialogResult.Cancel };
        form.CancelButton = cancel; return cancel;
    }

    public static void Mount(Form form, Control content, Control? header, params Button[] actions)
    {
        var layout = new TableLayoutPanel { Dock = DockStyle.Fill, ColumnCount = 1, RowCount = 3, Margin = Padding.Empty, BackColor = DesktopStyle.Paper };
        layout.ColumnStyles.Add(new(SizeType.Percent, 100));
        layout.RowStyles.Add(new(SizeType.AutoSize)); layout.RowStyles.Add(new(SizeType.Percent, 100)); layout.RowStyles.Add(new(SizeType.AutoSize));
        if (header is not null) layout.Controls.Add(header, 0, 0);
        var middle = new Panel { Dock = DockStyle.Fill, Margin = Padding.Empty, Padding = content is QuietScrollPanel ? Padding.Empty : new(24, 0, 24, 0), BackColor = DesktopStyle.Paper };
        content.Dock = DockStyle.Fill; content.Margin = Padding.Empty; middle.Controls.Add(content); layout.Controls.Add(middle, 0, 1);
        var footer = Actions(actions); footer.Padding = new(24, 16, 16, 16);
        layout.Controls.Add(footer, 0, 2); form.Controls.Add(layout);
        DesktopStyle.CompleteLayout(form);
    }

    public static QuietViewport Grid(DataGridView grid)
    {
        grid.Dock = DockStyle.None; grid.BorderStyle = BorderStyle.None;
        grid.BackgroundColor = DesktopStyle.Panel; grid.GridColor = DesktopStyle.Border;
        grid.Font = DesktopStyle.UiFont; grid.EnableHeadersVisualStyles = false;
        grid.DefaultCellStyle = new() { BackColor = DesktopStyle.Panel, ForeColor = DesktopStyle.Ink, SelectionBackColor = DesktopStyle.Panel, SelectionForeColor = DesktopStyle.Ink, Padding = new(12, 8, 12, 8), WrapMode = DataGridViewTriState.True, Alignment = DataGridViewContentAlignment.MiddleLeft };
        grid.ColumnHeadersDefaultCellStyle = new() { BackColor = DesktopStyle.Soft, ForeColor = DesktopStyle.Ink, SelectionBackColor = DesktopStyle.Soft, SelectionForeColor = DesktopStyle.Ink, Font = new(DesktopStyle.UiFont.FontFamily, DesktopStyle.CaptionSize, FontStyle.Bold), Padding = new(12, 8, 12, 8), Alignment = DataGridViewContentAlignment.MiddleLeft };
        grid.SelectionMode = DataGridViewSelectionMode.FullRowSelect; grid.MultiSelect = false;
        void SelectionPalette(bool focused)
        {
            var background = focused ? DesktopStyle.Selection : DesktopStyle.Panel;
            var foreground = focused ? DesktopStyle.OnSelection : DesktopStyle.Ink;
            if (grid.DefaultCellStyle.SelectionBackColor == background && grid.DefaultCellStyle.SelectionForeColor == foreground) return;
            // Replace the style as one value so DataGridView invalidates its
            // inherited cell styles as focus moves into an editing control.
            var style = grid.DefaultCellStyle.Clone();
            style.SelectionBackColor = background; style.SelectionForeColor = foreground;
            grid.DefaultCellStyle = style;
            grid.Invalidate();
        }
        // A current cell still supports keyboard editing; an inactive table
        // must not leave a seemingly random colored cell behind.
        grid.Enter += (_, _) => SelectionPalette(true); grid.Leave += (_, _) => SelectionPalette(false);
        grid.GotFocus += (_, _) => SelectionPalette(true);
        grid.LostFocus += (_, _) => { if (!grid.ContainsFocus) SelectionPalette(false); };
        grid.SystemColorsChanged += (_, _) => SelectionPalette(grid.ContainsFocus);
        grid.ColumnHeadersHeight = 44; grid.ColumnHeadersHeightSizeMode = DataGridViewColumnHeadersHeightSizeMode.DisableResizing;
        grid.RowTemplate.MinimumHeight = 44; grid.RowTemplate.Height = 44;
        grid.AutoSizeRowsMode = DataGridViewAutoSizeRowsMode.AllCells;
        grid.CellBorderStyle = DataGridViewCellBorderStyle.SingleHorizontal;
        grid.CellPainting += (_,e) => {
            if(e.RowIndex<0||e.ColumnIndex<0||grid.Columns[e.ColumnIndex] is not DataGridViewCheckBoxColumn)return;
            e.Paint(e.CellBounds,DataGridViewPaintParts.Background|DataGridViewPaintParts.SelectionBackground|DataGridViewPaintParts.Border);
            int size=(int)(20*grid.DeviceDpi/96f);var box=new Rectangle(e.CellBounds.Left+(e.CellBounds.Width-size)/2,e.CellBounds.Top+(e.CellBounds.Height-size)/2,size,size);
            var state=e.Graphics!.Save();
            try { e.Graphics.SetClip(Rectangle.Intersect(e.CellBounds,grid.ClientRectangle));BrandCheckBox.PaintGlyph(e.Graphics,box,e.FormattedValue is true?CheckState.Checked:CheckState.Unchecked,!grid.ReadOnly&&!grid.Rows[e.RowIndex].Cells[e.ColumnIndex].ReadOnly); }
            finally { e.Graphics.Restore(state); }
            e.Handled=true;
        };
        grid.ColumnHeadersBorderStyle = DataGridViewHeaderBorderStyle.None;
        grid.RowHeadersVisible = false; grid.AllowUserToResizeRows = false;
        void Density()
        {
            // These are data objects rather than Controls; WinForms does not
            // scale their dimensions with the surrounding dialog.
            float scale = grid.DeviceDpi / 96f; int height = (int)Math.Round(44 * scale);
            grid.ColumnHeadersHeight = height; grid.RowTemplate.MinimumHeight = height; grid.RowTemplate.Height = height;
            foreach (DataGridViewRow row in grid.Rows) row.MinimumHeight = height;
            var padding = new Padding((int)(12 * scale), (int)(8 * scale), (int)(12 * scale), (int)(8 * scale));
            grid.DefaultCellStyle.Padding = padding; grid.ColumnHeadersDefaultCellStyle.Padding = padding;
        }
        grid.HandleCreated += (_, _) => Density(); grid.DpiChangedAfterParent += (_, _) => Density();
        return new QuietViewport(grid) { Dock = DockStyle.Fill, BackColor = DesktopStyle.Panel };
    }

    public static QuietViewport Tree(TreeView tree)
    {
        tree.Dock = DockStyle.None; tree.BorderStyle = BorderStyle.None;
        tree.Font = DesktopStyle.UiFont; tree.ForeColor = DesktopStyle.Ink;
        tree.BackColor = DesktopStyle.Panel; tree.ItemHeight = 32; tree.Indent = 20;
        tree.FullRowSelect = true; tree.ShowLines = false; tree.ShowNodeToolTips = true;
        tree.DrawMode=TreeViewDrawMode.OwnerDrawText;
        tree.DrawNode+=(_,e)=>{
            if(e.Node is null)return;bool selected=e.Node.IsSelected&&tree.ContainsFocus;
            using var fill=new SolidBrush(selected?DesktopStyle.Selection:DesktopStyle.Panel);e.Graphics.FillRectangle(fill,e.Bounds);
            TextRenderer.DrawText(e.Graphics,e.Node.Text,e.Node.NodeFont??tree.Font,e.Bounds,selected?DesktopStyle.OnSelection:DesktopStyle.Ink,TextFormatFlags.VerticalCenter|TextFormatFlags.NoPrefix);
        };
        void Density() { tree.ItemHeight = (int)Math.Round(32 * tree.DeviceDpi / 96f); tree.Indent = (int)Math.Round(20 * tree.DeviceDpi / 96f); }
        tree.HandleCreated += (_, _) => Density(); tree.DpiChangedAfterParent += (_, _) => Density();
        return new QuietViewport(tree) { Dock = DockStyle.Fill, BackColor = DesktopStyle.Panel };
    }

    internal static IEnumerable<Control> Descendants(Control control)
    {
        foreach (Control child in control.Controls) { yield return child; foreach (var nested in Descendants(child)) yield return nested; }
    }

    private sealed class InputFrame : Panel
    {
        private readonly Control input;
        public InputFrame(Control input)
        {
            this.input = input; BackColor = DesktopStyle.Panel; DoubleBuffered = true; ResizeRedraw = true;
            Controls.Add(input);
            input.GotFocus += (_, _) => Invalidate(); input.LostFocus += (_, _) => Invalidate();
        }
        protected override void OnLayout(LayoutEventArgs e)
        {
            base.OnLayout(e);
            if (input is null) return;
            int inset = (int)(12 * DeviceDpi / 96f), height = input.PreferredSize.Height;
            input.SetBounds(inset, Math.Max(0, (ClientSize.Height - height) / 2), Math.Max(1, ClientSize.Width - inset * 2), height);
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            base.OnPaint(e);
            if (Width < 3 || Height < 3) return;
            e.Graphics.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            using var path = DesktopStyle.Rounded(new(1, 1, Width - 3, Height - 3), (int)(8 * DeviceDpi / 96f));
            using var stroke = new Pen(input.ContainsFocus ? DesktopStyle.Focus : DesktopStyle.ControlBorder, input.ContainsFocus ? 2 : 1);
            e.Graphics.DrawPath(stroke, path);
        }
    }
}
