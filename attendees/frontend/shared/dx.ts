/**
 * DevExtreme setup shared by every page: the theme, and `window.DevExpress` so that the browser suites
 * (and the console) can reach a widget with `DevExpress.ui.dxDataGrid.getInstance(element)`.
 * Pages render widgets through `devextreme-vue` components; this global is not for building them.
 */
import 'devextreme/dist/css/dx.light.compact.css';
import fx from 'devextreme/animation/fx';
import dxDataGrid from 'devextreme/ui/data_grid';
import dxForm from 'devextreme/ui/form';
import dxPopup from 'devextreme/ui/popup';
import dxSelectBox from 'devextreme/ui/select_box';
import dxTagBox from 'devextreme/ui/tag_box';
import dxDateBox from 'devextreme/ui/date_box';
import dxCheckBox from 'devextreme/ui/check_box';
import dxTextBox from 'devextreme/ui/text_box';
import dxButton from 'devextreme/ui/button';

if (typeof window !== 'undefined') {
  (window as any).DevExpress = {
    fx,
    ui: { dxDataGrid, dxForm, dxPopup, dxSelectBox, dxTagBox, dxDateBox, dxCheckBox, dxTextBox, dxButton },
  };
}
