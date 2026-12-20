import { Row, Section } from "../components/Form";
import { useSetting } from "../components/context";
import { SdkField } from "./components";
import styles from "./Sdk.module.css";

export function XcodePage() {
  const [value, set] = useSetting<string>("languages.swift.xcode");
  return (
    <div className={styles.page}>
      <Section>
        <Row
          label="Xcode"
          hint="Xcode whose tools this project uses: sourcekit-lsp, xcodebuild, simctl, lldb-dap and terminals get it as DEVELOPER_DIR. Changing it restarts sourcekit-lsp."
        >
          <SdkField
            value={value}
            onChange={set}
            kind="xcode"
            emptyLabel="Default"
            emptyDetail="xcode-select"
            directory
            browseTitle="Select Xcode"
            aria-label="Xcode"
          />
        </Row>
      </Section>
    </div>
  );
}
