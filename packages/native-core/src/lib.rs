pub fn package_name() -> &'static str {
    "native-dom-native-core"
}

#[cfg(test)]
mod tests {
    use super::package_name;

    #[test]
    fn exposes_package_name() {
        assert_eq!(package_name(), "native-dom-native-core");
    }
}

